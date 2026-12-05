import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const OUT_DIR = path.resolve('icons');
const BG = [15, 17, 21];       // #0f1115
const PANEL = [26, 31, 41];    // #1a1f29
const RING = [51, 65, 85];     // #334155
const DOMINO1 = [56, 189, 248];// #38bdf8
const DOMINO2 = [245, 158, 11];// #f59e0b
const DOT = [15, 17, 21];      // #0f1115

function makeCrcTable() {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[n] = c >>> 0;
  }
  return table;
}

const CRC_TABLE = makeCrcTable();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // filter: None
    rgba.copy(raw, rowStart + 1, y * stride, (y + 1) * stride);
  }

  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    sig,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function sdRoundedBox(px, py, cx, cy, hw, hh, r) {
  const qx = Math.abs(px - cx) - hw + r;
  const qy = Math.abs(py - cy) - hh + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

function blend(dst, src, alpha) {
  const a = Math.max(0, Math.min(1, alpha));
  return [
    dst[0] + (src[0] - dst[0]) * a,
    dst[1] + (src[1] - dst[1]) * a,
    dst[2] + (src[2] - dst[2]) * a,
  ];
}

function smoothCoverage(dist, aa) {
  return Math.max(0, Math.min(1, 0.5 - dist / aa));
}

function renderIcon(size) {
  const buf = Buffer.alloc(size * size * 4);
  const aa = 1.5 / size;

  for (let y = 0; y < size; y++) {
    const ny = (y + 0.5) / size;
    for (let x = 0; x < size; x++) {
      const nx = (x + 0.5) / size;
      let col = BG;

      // Maskable safe-zone circle (radius 0.36 sits cleanly inside 0.40 safe zone)
      const dCircle = Math.hypot(nx - 0.5, ny - 0.5) - 0.35;
      col = blend(col, PANEL, smoothCoverage(dCircle, aa));

      const dRing = Math.abs(Math.hypot(nx - 0.5, ny - 0.5) - 0.35) - 0.012;
      col = blend(col, RING, smoothCoverage(dRing, aa));

      // Big Domino #1 (left vertical tile)
      const dDom1 = sdRoundedBox(nx, ny, 0.415, 0.5, 0.068, 0.165, 0.024);
      col = blend(col, DOMINO1, smoothCoverage(dDom1, aa));

      // Big Domino #2 (right vertical tile)
      const dDom2 = sdRoundedBox(nx, ny, 0.585, 0.5, 0.068, 0.165, 0.024);
      col = blend(col, DOMINO2, smoothCoverage(dDom2, aa));

      // Domino pips and horizontal dividers
      const dBar1 = sdRoundedBox(nx, ny, 0.415, 0.5, 0.042, 0.007, 0.003);
      const dBar2 = sdRoundedBox(nx, ny, 0.585, 0.5, 0.042, 0.007, 0.003);
      const dPip1 = Math.hypot(nx - 0.415, ny - 0.42) - 0.02;
      const dPip2a = Math.hypot(nx - 0.585, ny - 0.42) - 0.02;
      const dPip2b = Math.hypot(nx - 0.585, ny - 0.58) - 0.02;
      const dMarks = Math.min(dBar1, dBar2, dPip1, dPip2a, dPip2b);
      col = blend(col, DOT, smoothCoverage(dMarks, aa));

      const idx = (y * size + x) * 4;
      buf[idx] = Math.round(col[0]);
      buf[idx + 1] = Math.round(col[1]);
      buf[idx + 2] = Math.round(col[2]);
      buf[idx + 3] = 255;
    }
  }

  return encodePng(size, size, buf);
}

fs.mkdirSync(OUT_DIR, { recursive: true });
for (const size of [192, 512]) {
  const outPath = path.join(OUT_DIR, `icon-${size}.png`);
  const png = renderIcon(size);
  fs.writeFileSync(outPath, png);
  console.log(`Generated ${outPath} (${png.length} bytes)`);
}
