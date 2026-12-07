'use strict';
/**
 * Launcher icon: the adult pet on a round background, rendered in pure Node
 * (no canvas) and encoded as PNG.
 */
const zlib = require('zlib');
const P = require('../shared/pet');
const { crc32 } = require('./zip');

function png(width, height, rgba) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0; // filter: none
    rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(td));
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const rgb = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

function launcherIcon(state, size = 192) {
  const buf = Buffer.alloc(size * size * 4);
  const bg = rgb(P.mix(state.background, '#ffffff', 0.12));
  const pal = P.palette(state);
  const sp = P.species(state.species);
  const grid = P.compose(sp.stages.adult, P.FACES.happy, false, 0);
  const cell = Math.floor((size * 0.62) / 16);
  const x0 = Math.round((size - cell * 16) / 2);
  const y0 = Math.round((size - cell * 16) / 2 + size * 0.02);
  const r = size / 2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // 4x4 supersampling for a smooth circle edge
      let cover = 0;
      for (let sy = 0; sy < 4; sy++) {
        for (let sx = 0; sx < 4; sx++) {
          const dx = x + (sx + 0.5) / 4 - r;
          const dy = y + (sy + 0.5) / 4 - r;
          if (dx * dx + dy * dy <= r * r) cover++;
        }
      }
      const i = (y * size + x) * 4;
      let c = bg;
      const gx = Math.floor((x - x0) / cell);
      const gy = Math.floor((y - y0) / cell);
      if (gx >= 0 && gx < 16 && gy >= 0 && gy < 16 && grid[gy][gx] !== '.') c = rgb(pal[grid[gy][gx]]);
      buf[i] = c[0];
      buf[i + 1] = c[1];
      buf[i + 2] = c[2];
      buf[i + 3] = Math.round((cover / 16) * 255);
    }
  }
  return png(size, size, buf);
}

module.exports = { launcherIcon, png };
