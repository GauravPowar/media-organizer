import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j += 1) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePng(size, renderPixel) {
  const raw = Buffer.alloc(size * (1 + size * 4));
  for (let y = 0; y < size; y += 1) {
    const rowStart = y * (1 + size * 4);
    raw[rowStart] = 0;
    for (let x = 0; x < size; x += 1) {
      const [r, g, b, a] = renderPixel(x, y, size);
      const px = rowStart + 1 + x * 4;
      raw[px] = r;
      raw[px + 1] = g;
      raw[px + 2] = b;
      raw[px + 3] = a;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const compressed = zlib.deflateSync(raw, { level: 9 });
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function pointInTriangle(px, py, ax, ay, bx, by, cx, cy) {
  const d1 = (px - bx) * (ay - by) - (ax - bx) * (py - by);
  const d2 = (px - cx) * (by - cy) - (bx - cx) * (py - cy);
  const d3 = (px - ax) * (cy - ay) - (cx - ax) * (py - ay);
  const hasNeg = d1 < 0 || d2 < 0 || d3 < 0;
  const hasPos = d1 > 0 || d2 > 0 || d3 > 0;
  return !(hasNeg && hasPos);
}

function renderLogoPixel(x, y, size) {
  const nx = (x + 0.5) / size;
  const ny = (y + 0.5) / size;

  // Rounded square mask
  const pad = 0.06;
  const rad = 0.22;
  const cx = Math.max(pad + rad, Math.min(1 - pad - rad, nx));
  const cy = Math.max(pad + rad, Math.min(1 - pad - rad, ny));
  const dx = nx - cx;
  const dy = ny - cy;
  const dist = Math.hypot(dx, dy);
  if (dist > rad) {
    return [0, 0, 0, 0];
  }

  // Soft anti-aliased edge
  const edgeAlpha = dist > rad - 1.5 / size ? Math.max(0, Math.min(1, (rad - dist) * size / 1.5)) : 1;

  // Background gradient: dark charcoal -> deep crimson edge
  let r = Math.round(24 + (1 - ny) * 14);
  let g = 20;
  let b = 22;

  // Subtle red inner border glow
  if (dist > rad - 0.045) {
    r = 229;
    g = 9;
    b = 20;
  }

  // Red rounded badge behind play triangle
  const badgeDist = Math.hypot(nx - 0.5, ny - 0.5);
  if (badgeDist <= 0.31) {
    r = 229;
    g = 9;
    b = 20;
  }

  // Crisp white play triangle
  if (pointInTriangle(nx, ny, 0.41, 0.33, 0.41, 0.67, 0.67, 0.5)) {
    r = 255;
    g = 255;
    b = 255;
  }

  return [r, g, b, Math.round(255 * edgeAlpha)];
}

function buildIco(sizes) {
  const pngs = sizes.map((s) => ({ size: s, data: encodePng(s, renderLogoPixel) }));
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // ICO type
  header.writeUInt16LE(pngs.length, 4);

  const dirEntries = [];
  let offset = 6 + pngs.length * 16;

  for (const item of pngs) {
    const entry = Buffer.alloc(16);
    entry[0] = item.size >= 256 ? 0 : item.size;
    entry[1] = item.size >= 256 ? 0 : item.size;
    entry[2] = 0;
    entry[3] = 0;
    entry.writeUInt16LE(1, 4); // planes
    entry.writeUInt16LE(32, 6); // bpp
    entry.writeUInt32LE(item.data.length, 8);
    entry.writeUInt32LE(offset, 12);
    offset += item.data.length;
    dirEntries.push(entry);
  }

  return Buffer.concat([header, ...dirEntries, ...pngs.map((p) => p.data)]);
}

const outDir = path.resolve(process.cwd(), 'resources', 'icons');
fs.mkdirSync(outDir, { recursive: true });
const icoPath = path.join(outDir, 'icon.ico');
fs.writeFileSync(icoPath, buildIco([256, 64, 48, 32, 16]));
fs.writeFileSync(path.join(outDir, 'icon.png'), encodePng(256, renderLogoPixel));
console.log('Generated app icons ->', icoPath);
