/*
 * End-to-end smoke test of the watch pages, run under Node.
 * The @system.* modules are stubbed via module hooks so the REAL page code
 * (index.js / summary.js) executes: start a trip, feed GPS fixes, stop,
 * land on the summary, reprice after the fact.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const ABILITY = join(root, 'entry/src/main/js/MainAbility');

// ---------- @system.* stubs ----------

const calls = [];
const kv = {}; // storage backing store

globalThis.__systemStubs = {
  app: {
    terminate() { calls.push(['app.terminate']); }
  },
  geolocation: {
    _sub: null,
    subscribe(o) { this._sub = o; calls.push(['geo.subscribe']); },
    unsubscribe() { this._sub = null; calls.push(['geo.unsubscribe']); }
  },
  brightness: {
    keepOn: null,
    setKeepScreenOn(o) { this.keepOn = o.keepScreenOn; }
  },
  vibrator: {
    vibrate(o) { calls.push(['vibrate', o.mode]); }
  },
  storage: {
    get(o) {
      const v = Object.prototype.hasOwnProperty.call(kv, o.key) ? kv[o.key] : (o.default || '');
      if (o.success) o.success(v);
    },
    set(o) {
      kv[o.key] = o.value;
      if (o.success) o.success();
    }
  },
  router: {
    lastUri: null,
    replace(o) { this.lastUri = o.uri; calls.push(['router.replace', o.uri]); }
  }
};

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('@system.')) {
      return { url: 'virtual:' + specifier, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url.startsWith('virtual:@system.')) {
      const name = url.slice('virtual:@system.'.length);
      return {
        format: 'module',
        source: `export default globalThis.__systemStubs[${JSON.stringify(name)}];`,
        shortCircuit: true
      };
    }
    return nextLoad(url, context);
  }
});

const stubs = globalThis.__systemStubs;

/* The lite framework proxies `data` fields onto `this`; emulate that. */
function instantiate(page) {
  return Object.assign({}, page.data, page);
}

const indexPage = (await import('../entry/src/main/js/MainAbility/pages/index/index.js')).default;
const summaryPage = (await import('../entry/src/main/js/MainAbility/pages/summary/summary.js')).default;

// ~0.001 deg lat ~ 111.19 m
test('full trip: init -> start -> GPS fixes -> stop -> summary -> reprice', () => {
  const vm = instantiate(indexPage);

  vm.onInit();
  assert.equal(vm.rateText, '0.0');
  assert.equal(vm.tracking, false);

  // set rate to 2.0 before the trip (4 x +0.5)
  vm.incRate(); vm.incRate(); vm.incRate(); vm.incRate();
  assert.equal(vm.rateText, '2.0');
  assert.ok(kv.settings.includes('"rate":2'), 'settings persisted');

  vm.startTrip();
  assert.equal(vm.tracking, true);
  assert.equal(vm.statusText, 'GPS SEARCH...');
  assert.ok(stubs.geolocation._sub, 'subscribed to GPS');
  assert.equal(stubs.brightness.keepOn, true, 'screen kept on while tracking');

  // first fix: establishes start point
  stubs.geolocation._sub.success({ latitude: 10, longitude: 10, accuracy: 5 });
  assert.equal(vm.statusText, 'TRACKING');
  assert.equal(vm.distanceText, '0 m');

  // second fix: ~111 m north
  stubs.geolocation._sub.success({ latitude: 10.001, longitude: 10, accuracy: 5 });
  assert.equal(vm.distanceText, '111 m');
  assert.equal(vm.displacementText, '111 m');
  // 111.19 m at 2.0/km -> 0.22 (elapsed ~0 so no time surcharge)
  assert.equal(vm.priceText, '0.22');

  // a garbage fix must not corrupt the trip
  stubs.geolocation._sub.success({ latitude: NaN, longitude: 10, accuracy: 5 });
  assert.equal(vm.distanceText, '111 m');

  // walk back to start: distance grows, displacement returns to ~0
  stubs.geolocation._sub.success({ latitude: 10, longitude: 10, accuracy: 5 });
  assert.equal(vm.distanceText, '222 m');
  assert.equal(vm.displacementText, '0 m');

  vm.stopTrip();
  assert.equal(vm.tracking, false);
  assert.equal(stubs.geolocation._sub, null, 'unsubscribed on stop');
  assert.equal(stubs.brightness.keepOn, false, 'screen release on stop');
  assert.equal(stubs.router.lastUri, 'pages/summary/summary');
  assert.ok(kv.lastTrip, 'trip persisted');
  const saved = JSON.parse(kv.lastTrip);
  assert.ok(Math.abs(saved.distanceM - 222.39) < 0.5, `saved distance ${saved.distanceM}`);
  assert.equal(saved.rate, 2);

  // ----- summary page: price can still be set/changed after the trip -----
  const sm = instantiate(summaryPage);
  sm.onInit();
  assert.equal(sm.distanceText, '222 m');
  assert.equal(sm.displacementText, '0 m');
  // 222.39 m at 2.0/km = 0.44
  assert.equal(sm.totalText, '0.44');

  // bump rate to 2.5 after the fact -> total recalculates: 0.222 km * 2.5 = 0.56
  sm.incRate();
  assert.equal(sm.rateText, '2.5');
  assert.equal(sm.totalText, '0.56');

  // add a time surcharge after the fact; saved elapsedMs ~0 so total unchanged
  sm.incSur();
  assert.equal(sm.surAmtText, '0.5');
  assert.equal(sm.totalText, '0.56');
  assert.ok(sm.breakdownText.indexOf('DIST 0.56') === 0, sm.breakdownText);

  // adjusted pricing becomes the default for the next trip
  assert.ok(kv.settings.includes('"rate":2.5'), kv.settings);

  sm.goHome();
  assert.equal(stubs.router.lastUri, 'pages/index/index');
});

test('surcharge applied to elapsed time on summary', () => {
  // 9 minutes elapsed, 1.0 every 2 min -> 4 intervals
  kv.lastTrip = JSON.stringify({
    distanceM: 1000, displacementM: 800, elapsedMs: 9 * 60000,
    rate: 2, surAmt: 1, surMin: 2
  });
  const sm = instantiate(summaryPage);
  sm.onInit();
  // 1 km * 2 + 4 * 1 = 6
  assert.equal(sm.totalText, '6.00');
  assert.equal(sm.elapsedText, '9:00');
});

test('long-press big steps and bounds', () => {
  const vm = instantiate(indexPage);
  vm.onInit();
  vm.rate = 0;
  vm.incRateBig();
  assert.equal(vm.rate, 5);
  vm.decRate();
  vm.decRateBig(); // would go negative -> clamps to 0
  assert.equal(vm.rate, 0);
  vm.surMin = 1;
  vm.decMin(); // clamps at 1
  assert.equal(vm.surMin, 1);
});

test('GPS failure codes map to readable status', () => {
  const vm = instantiate(indexPage);
  assert.equal(vm.gpsErrorText(601), 'NO GPS PERMISSION');
  assert.equal(vm.gpsErrorText(602), 'NO GPS PERMISSION');
  assert.equal(vm.gpsErrorText(800), 'GPS WEAK SIGNAL');
  assert.equal(vm.gpsErrorText(801), 'TURN LOCATION ON');
});

test('swipe right exits only when not tracking', () => {
  const vm = instantiate(indexPage);
  vm.tracking = true;
  const before = calls.filter(c => c[0] === 'app.terminate').length;
  vm.onPageSwipe({ direction: 'right' });
  assert.equal(calls.filter(c => c[0] === 'app.terminate').length, before);
  vm.tracking = false;
  vm.onPageSwipe({ direction: 'right' });
  assert.equal(calls.filter(c => c[0] === 'app.terminate').length, before + 1);
});

// ---------- static consistency checks (hml <-> js <-> config) ----------

const pages = [
  { name: 'index', page: indexPage },
  { name: 'summary', page: summaryPage }
];

for (const { name, page } of pages) {
  test(`hml handlers and bindings exist in ${name}.js`, () => {
    const hml = readFileSync(join(ABILITY, `pages/${name}/${name}.hml`), 'utf8');

    for (const m of hml.matchAll(/(?:onclick|onlongpress|on:click|on:swipe|@click)="(\w+)"/g)) {
      assert.equal(typeof page[m[1]], 'function', `missing handler ${m[1]}`);
    }
    for (const m of hml.matchAll(/\{\{\s*!?\s*([A-Za-z_]\w*)\s*\}\}/g)) {
      assert.ok(m[1] in page.data, `binding {{${m[1]}}} not in data`);
    }
    // every class used in hml is defined in css
    const css = readFileSync(join(ABILITY, `pages/${name}/${name}.css`), 'utf8');
    for (const m of hml.matchAll(/class="([\w -]+)"/g)) {
      for (const cls of m[1].split(/\s+/)) {
        assert.ok(css.includes('.' + cls + ' '), `class .${cls} missing in ${name}.css`);
      }
    }
  });
}

test('config.json is valid and consistent with the file tree', () => {
  const cfg = JSON.parse(readFileSync(join(root, 'entry/src/main/config.json'), 'utf8'));
  assert.equal(cfg.module.deviceType[0], 'liteWearable');
  assert.ok(cfg.module.reqPermissions.some(p => p.name === 'ohos.permission.LOCATION'));

  for (const p of cfg.module.js[0].pages) {
    const base = join(ABILITY, p);
    for (const ext of ['.hml', '.js', '.css']) {
      assert.ok(existsSync(base + ext), `missing ${p}${ext}`);
    }
  }
  // resource references resolve
  const strings = JSON.parse(readFileSync(join(root, 'entry/src/main/resources/base/element/string.json'), 'utf8'));
  const names = strings.string.map(s => s.name);
  const raw = JSON.stringify(cfg);
  for (const m of raw.matchAll(/\$string:(\w+)/g)) {
    assert.ok(names.includes(m[1]), `$string:${m[1]} missing in string.json`);
  }
  assert.ok(existsSync(join(root, 'entry/src/main/resources/base/media/icon.png')), 'icon.png missing');
});

test('wearable JS stays inside the lite ES6 subset', () => {
  const files = [
    'app.js',
    'common/tracklogic.js',
    'pages/index/index.js',
    'pages/summary/summary.js'
  ];
  // constructs the lite runtime does not support
  const banned = [/\basync\b/, /\bawait\b/, /\bPromise\b/, /\.\.\./, /\bnew Map\b/, /\bnew Set\b/, /\?\./, /\?\?/, /\bfunction\s*\*/];
  for (const f of files) {
    const src = readFileSync(join(ABILITY, f), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/^\s*\/\/.*$/gm, '')
      .replace(/'[^'\n]*'/g, "''")
      .replace(/"[^"\n]*"/g, '""');
    for (const re of banned) {
      assert.ok(!re.test(src), `${f} uses unsupported construct ${re}`);
    }
  }
});
