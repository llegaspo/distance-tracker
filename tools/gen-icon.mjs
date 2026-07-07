// Generates the app icons (104x104 icon.png, 92x92 icon_small.png — same
// sizes as Huawei's official lite wearable sample). Pure Node, no deps.
// Run: node tools/gen-icon.mjs
import { deflateSync } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

function crc32(buf) {
  let c, table = [];
  for (let n = 0; n < 256; n++) {
    c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  let crc = 0xffffffff;
  for (const b of buf) crc = table[(crc ^ b) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

function png(width, height, pixelFn) {
  const raw = Buffer.alloc(height * (1 + width * 4));
  for (let y = 0; y < height; y++) {
    const row = y * (1 + width * 4);
    raw[row] = 0; // filter: none
    for (let x = 0; x < width; x++) {
      const [r, g, b, a] = pixelFn(x, y);
      const o = row + 1 + x * 4;
      raw[o] = r; raw[o + 1] = g; raw[o + 2] = b; raw[o + 3] = a;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; ihdr[9] = 6; // 8-bit RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// distance from point p to segment a-b
function segDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const l2 = dx * dx + dy * dy;
  let t = l2 === 0 ? 0 : ((px - ax) * dx + (py - ay) * dy) / l2;
  t = Math.max(0, Math.min(1, t));
  const qx = ax + t * dx, qy = ay + t * dy;
  return Math.hypot(px - qx, py - qy);
}

function makeIcon(size) {
  const s = size / 104; // designed on a 104 grid
  const path = [
    [22, 78], [40, 62], [36, 44], [58, 40], [66, 24], [82, 26],
  ].map(([x, y]) => [x * s, y * s]);
  const lineW = 5 * s;
  const startDot = { x: path[0][0], y: path[0][1], r: 8 * s };
  const endDot = { x: path[5][0], y: path[5][1], r: 8 * s };
  const cx = size / 2, cy = size / 2, R = size / 2;

  return png(size, size, (x, y) => {
    const d = Math.hypot(x - cx, y - cy);
    if (d > R) return [0, 0, 0, 0];               // outside circle: transparent
    // background: dark slate
    let px = [16, 20, 24, 255];
    // route line: green
    for (let i = 0; i < path.length - 1; i++) {
      if (segDist(x, y, path[i][0], path[i][1], path[i + 1][0], path[i + 1][1]) < lineW / 2) {
        px = [27, 163, 90, 255];
      }
    }
    // start dot: white ring
    const ds = Math.hypot(x - startDot.x, y - startDot.y);
    if (ds < startDot.r) px = ds < startDot.r * 0.5 ? [16, 20, 24, 255] : [255, 255, 255, 255];
    // end dot: gold
    const de = Math.hypot(x - endDot.x, y - endDot.y);
    if (de < endDot.r) px = [255, 210, 77, 255];
    // subtle rim
    if (d > R - 2 * s) px = [43, 47, 54, 255];
    return px;
  });
}

const media = join(root, 'entry/src/main/resources/base/media');
mkdirSync(media, { recursive: true });
writeFileSync(join(media, 'icon.png'), makeIcon(104));
writeFileSync(join(media, 'icon_small.png'), makeIcon(92));
console.log('icons written to', media);
