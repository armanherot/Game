import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  }
  CRC_TABLE[i] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  const combined = Buffer.concat([typeBuf, data]);
  crcBuf.writeUInt32BE(crc32(combined), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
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
    raw[rowStart] = 0; // no filter
    rgba.copy(raw, rowStart + 1, y * stride, (y + 1) * stride);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([signature, pngChunk('IHDR', ihdr), pngChunk('IDAT', idat), pngChunk('IEND', Buffer.alloc(0))]);
}

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function sdRoundedRect(px, py, cx, cy, hw, hh, r) {
  const qx = Math.abs(px - cx) - hw + r;
  const qy = Math.abs(py - cy) - hh + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

function pointInPoly(px, py, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i][0];
    const yi = pts[i][1];
    const xj = pts[j][0];
    const yj = pts[j][1];
    const intersect = (yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function distToSegment(px, py, ax, ay, bx, by) {
  const abx = bx - ax;
  const aby = by - ay;
  const len2 = abx * abx + aby * aby;
  const t = len2 > 0 ? clamp01(((px - ax) * abx + (py - ay) * aby) / len2) : 0;
  return Math.hypot(px - (ax + abx * t), py - (ay + aby * t));
}

function distToPolyEdge(px, py, pts) {
  let minD = Infinity;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const d = distToSegment(px, py, a[0], a[1], b[0], b[1]);
    if (d < minD) minD = d;
  }
  return minD;
}

const CROWN_PTS = [
  [36, 78],
  [42, 46],
  [56, 60],
  [64, 38],
  [72, 60],
  [86, 46],
  [92, 78],
];

const JEWELS = [
  [64, 36, 5.2],
  [42, 44, 4.2],
  [86, 44, 4.2],
];

function blend(dst, r, g, b, a) {
  const sa = clamp01(a);
  const da = dst[3] / 255;
  const outA = sa + da * (1 - sa);
  if (outA <= 0) return;
  dst[0] = Math.round((r * sa + dst[0] * da * (1 - sa)) / outA);
  dst[1] = Math.round((g * sa + dst[1] * da * (1 - sa)) / outA);
  dst[2] = Math.round((b * sa + dst[2] * da * (1 - sa)) / outA);
  dst[3] = Math.round(outA * 255);
}

/**
 * Renders the Takhta Benih crown emblem as an anti-aliased RGBA PNG buffer.
 * @param {number} size Pixel width/height
 * @param {'rounded'|'circle'|'square'|'foreground'} variant
 */
export function renderIconPng(size, variant = 'rounded') {
  const rgba = Buffer.alloc(size * size * 4);
  const scale = variant === 'foreground' ? 0.62 : variant === 'square' ? 0.84 : 1;
  const samplePx = [0, 0, 0, 0];

  const evalPixel = (x, y) => {
    samplePx[0] = 0;
    samplePx[1] = 0;
    samplePx[2] = 0;
    samplePx[3] = 0;

    // Map pixel into 128x128 SVG coordinate space
    const u = ((x / size) - 0.5) / scale + 0.5;
    const v = ((y / size) - 0.5) / scale + 0.5;
    const px = u * 128;
    const py = v * 128;
    const aa = 128 / size / scale;

    if (variant !== 'foreground') {
      const bx = (x / size) * 128;
      const by = (y / size) * 128;
      const baa = 128 / size;
      let bgDist = -100;
      if (variant === 'rounded') {
        bgDist = sdRoundedRect(bx, by, 64, 64, 64, 64, 26);
      } else if (variant === 'circle') {
        bgDist = Math.hypot(bx - 64, by - 64) - 63;
      }
      const bgCov = clamp01(0.5 - bgDist / baa);
      if (bgCov > 0) {
        // Subtle sunlit top-to-bottom emerald gradient
        const grad = clamp01(by / 128);
        const br = Math.round(54 - grad * 18);
        const bg = Math.round(74 - grad * 22);
        const bb = Math.round(52 - grad * 16);
        blend(samplePx, br, bg, bb, bgCov);
      } else {
        return;
      }
    }

    // Emblem medallion circle
    const r = Math.hypot(px - 64, py - 64);
    const medFill = clamp01(0.5 - (r - 46) / aa);
    if (medFill > 0) {
      const mGrad = clamp01((py - 18) / 92);
      blend(samplePx, Math.round(70 - mGrad * 18), Math.round(50 - mGrad * 12), Math.round(35 - mGrad * 8), medFill);
    }
    const medRing = clamp01(0.5 - (Math.abs(r - 46) - 2.6) / aa);
    if (medRing > 0) {
      blend(samplePx, 235, 184, 75, medRing);
    }

    // Crown shadow
    const shInside = pointInPoly(px, py - 2.5, CROWN_PTS);
    const shDist = distToPolyEdge(px, py - 2.5, CROWN_PTS);
    const shCov = shInside ? 1 : clamp01(0.5 - shDist / aa);
    if (shCov > 0) {
      blend(samplePx, 24, 16, 10, shCov * 0.35);
    }

    // Crown body + dark gold stroke
    const crownInside = pointInPoly(px, py, CROWN_PTS);
    const crownEdge = distToPolyEdge(px, py, CROWN_PTS);
    const crownFill = crownInside ? 1 : clamp01(0.5 - crownEdge / aa);
    if (crownFill > 0) {
      const cGrad = clamp01((py - 38) / 40);
      blend(samplePx, Math.round(252 - cGrad * 20), Math.round(212 - cGrad * 34), Math.round(92 - cGrad * 32), crownFill);
    }
    const crownStroke = clamp01(0.5 - (crownEdge - 1.6) / aa);
    if (crownStroke > 0) {
      blend(samplePx, 143, 99, 20, crownStroke);
    }

    // Crown base band
    const bandDist = sdRoundedRect(px, py, 64, 85, 28, 5, 3.6);
    const bandCov = clamp01(0.5 - bandDist / aa);
    if (bandCov > 0) {
      blend(samplePx, 194, 135, 30, bandCov);
    }
    const bandStroke = clamp01(0.5 - (Math.abs(bandDist) - 0.9) / aa);
    if (bandStroke > 0) {
      blend(samplePx, 132, 86, 18, bandStroke);
    }

    // Crown peak jewels
    for (const [jx, jy, jr] of JEWELS) {
      const jd = Math.hypot(px - jx, py - jy) - jr;
      const jc = clamp01(0.5 - jd / aa);
      if (jc > 0) {
        blend(samplePx, 255, 242, 179, jc);
      }
      const js = clamp01(0.5 - (Math.abs(jd) - 0.8) / aa);
      if (js > 0) {
        blend(samplePx, 158, 108, 22, js);
      }
    }
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      evalPixel(x + 0.5, y + 0.5);
      const idx = (y * size + x) * 4;
      rgba[idx] = samplePx[0];
      rgba[idx + 1] = samplePx[1];
      rgba[idx + 2] = samplePx[2];
      rgba[idx + 3] = samplePx[3];
    }
  }

  return encodePng(size, size, rgba);
}

// Run directly when executed from CLI
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  const outDir = path.resolve(process.cwd(), 'public');
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'icon-192.png'), renderIconPng(192, 'rounded'));
  fs.writeFileSync(path.join(outDir, 'icon-512.png'), renderIconPng(512, 'rounded'));
  fs.writeFileSync(path.join(outDir, 'icon-maskable-512.png'), renderIconPng(512, 'square'));
  console.log('Generated public/icon-192.png, public/icon-512.png, public/icon-maskable-512.png');
}
