import app from '@system.app';
import geolocation from '@system.geolocation';
import brightness from '@system.brightness';
import vibrator from '@system.vibrator';
import storage from '@system.storage';
import router from '@system.router';
import logic from '../../common/tracklogic.js';

/* Module scope: the trip itself is not UI state, only its formatted values are.
 * Pages are destroyed on navigation, so a trip lives and dies on this page. */
let trip = null;
let startTime = 0;
let timerId = null;
let tickCount = 0;

const RATE_STEP = 0.5;
const RATE_STEP_BIG = 5;
const RATE_MAX = 9999;
const MIN_INTERVAL = 1;
const MAX_INTERVAL = 60;

export default {
    data: {
        tracking: false,
        hasFix: false,
        statusText: 'READY',
        distanceText: '0 m',
        displacementText: '0 m',
        elapsedText: '0:00',
        priceText: '0.00',
        rate: 0,
        surAmt: 0,
        surMin: 2,
        rateText: '0.0',
        surAmtText: '0.0',
        surMinText: '2'
    },

    onInit() {
        const _this = this;
        storage.get({
            key: 'settings',
            default: '',
            success: function (value) {
                if (value) {
                    try {
                        const s = JSON.parse(value);
                        if (typeof s.rate === 'number') { _this.rate = s.rate; }
                        if (typeof s.surAmt === 'number') { _this.surAmt = s.surAmt; }
                        if (typeof s.surMin === 'number' && s.surMin >= MIN_INTERVAL) { _this.surMin = s.surMin; }
                    } catch (e) {
                        console.info('settings parse failed');
                    }
                }
                _this.refreshSettingsText();
            },
            fail: function () {
                _this.refreshSettingsText();
            }
        });
    },

    onDestroy() {
        this.teardown();
    },

    onPageSwipe(e) {
        /* right swipe = leave app, but never while a trip is recording */
        if (e && e.direction === 'right' && !this.tracking) {
            this.teardown();
            app.terminate();
        }
    },

    startTrip() {
        if (this.tracking) {
            return;
        }
        trip = logic.createTrip();
        startTime = Date.now();
        tickCount = 0;
        this.tracking = true;
        this.hasFix = false;
        this.statusText = 'GPS SEARCH...';
        this.distanceText = '0 m';
        this.displacementText = '0 m';
        this.elapsedText = '0:00';
        this.refreshPrice();

        const _this = this;
        geolocation.subscribe({
            coordType: 'wgs84',
            success: function (pos) {
                _this.onFix(pos);
            },
            fail: function (data, code) {
                /* keep last good status once we have fixes; errors matter before the first one */
                if (!_this.hasFix) {
                    _this.statusText = _this.gpsErrorText(code);
                }
            }
        });
        timerId = setInterval(function () {
            _this.onTick();
        }, 1000);
        brightness.setKeepScreenOn({ keepScreenOn: true });
        vibrator.vibrate({ mode: 'short' });
    },

    onFix(pos) {
        if (!this.tracking || trip === null) {
            return;
        }
        const accepted = logic.addFix(trip, pos.latitude, pos.longitude, pos.accuracy);
        if (!accepted) {
            return;
        }
        if (!this.hasFix) {
            this.hasFix = true;
            this.statusText = 'TRACKING';
            vibrator.vibrate({ mode: 'short' });
        }
        this.distanceText = logic.formatDistance(trip.distanceM);
        this.displacementText = logic.formatDistance(trip.displacementM);
        this.refreshPrice();
    },

    onTick() {
        if (!this.tracking) {
            return;
        }
        const elapsedMs = Date.now() - startTime;
        this.elapsedText = logic.formatElapsed(elapsedMs);
        this.refreshPrice();
        tickCount = tickCount + 1;
        if (tickCount % 15 === 0) {
            /* autosave so a crash or accidental exit doesn't lose the trip */
            this.saveTripResult(elapsedMs, null);
        }
    },

    stopTrip() {
        if (!this.tracking) {
            return;
        }
        this.tracking = false;
        const elapsedMs = Date.now() - startTime;
        this.teardown();
        vibrator.vibrate({ mode: 'long' });
        this.saveTripResult(elapsedMs, function () {
            router.replace({ uri: 'pages/summary/summary' });
        });
    },

    teardown() {
        geolocation.unsubscribe();
        if (timerId !== null) {
            clearInterval(timerId);
            timerId = null;
        }
        brightness.setKeepScreenOn({ keepScreenOn: false });
    },

    saveTripResult(elapsedMs, done) {
        const result = {
            distanceM: trip === null ? 0 : trip.distanceM,
            displacementM: trip === null ? 0 : trip.displacementM,
            elapsedMs: elapsedMs,
            rate: this.rate,
            surAmt: this.surAmt,
            surMin: this.surMin
        };
        storage.set({
            key: 'lastTrip',
            value: JSON.stringify(result),
            success: function () {
                if (done) { done(); }
            },
            fail: function () {
                if (done) { done(); }
            }
        });
    },

    refreshPrice() {
        const elapsedMs = this.tracking ? (Date.now() - startTime) : 0;
        const distanceM = trip === null ? 0 : trip.distanceM;
        const total = logic.computePrice(distanceM, this.rate, elapsedMs, this.surAmt, this.surMin);
        this.priceText = total.toFixed(2);
    },

    refreshSettingsText() {
        this.rateText = this.rate.toFixed(1);
        this.surAmtText = this.surAmt.toFixed(1);
        this.surMinText = String(this.surMin);
    },

    saveSettings() {
        this.refreshSettingsText();
        this.refreshPrice();
        storage.set({
            key: 'settings',
            value: JSON.stringify({ rate: this.rate, surAmt: this.surAmt, surMin: this.surMin }),
            success: function () {},
            fail: function () {}
        });
    },

    changeRate(delta) {
        let v = this.rate + delta;
        if (v < 0) { v = 0; }
        if (v > RATE_MAX) { v = RATE_MAX; }
        this.rate = v;
        this.saveSettings();
    },
    incRate() { this.changeRate(RATE_STEP); },
    decRate() { this.changeRate(-RATE_STEP); },
    incRateBig() { this.changeRate(RATE_STEP_BIG); },
    decRateBig() { this.changeRate(-RATE_STEP_BIG); },

    changeSur(delta) {
        let v = this.surAmt + delta;
        if (v < 0) { v = 0; }
        if (v > RATE_MAX) { v = RATE_MAX; }
        this.surAmt = v;
        this.saveSettings();
    },
    incSur() { this.changeSur(RATE_STEP); },
    decSur() { this.changeSur(-RATE_STEP); },
    incSurBig() { this.changeSur(RATE_STEP_BIG); },
    decSurBig() { this.changeSur(-RATE_STEP_BIG); },

    changeMin(delta) {
        let v = this.surMin + delta;
        if (v < MIN_INTERVAL) { v = MIN_INTERVAL; }
        if (v > MAX_INTERVAL) { v = MAX_INTERVAL; }
        this.surMin = v;
        this.saveSettings();
    },
    incMin() { this.changeMin(1); },
    decMin() { this.changeMin(-1); },

    gpsErrorText(code) {
        if (code === 601 || code === 602) {
            return 'NO GPS PERMISSION';
        }
        if (code === 800) {
            return 'GPS WEAK SIGNAL';
        }
        if (code === 801) {
            return 'TURN LOCATION ON';
        }
        return 'GPS ERROR ' + code;
    }
};
