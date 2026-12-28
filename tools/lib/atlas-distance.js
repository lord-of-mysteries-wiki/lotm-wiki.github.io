'use strict';
const assert = require('node:assert/strict');
const sharp = require('sharp');

// An odd scale keeps every output texel centred on a sample of the finer mask.
const scale = 3, centre = 1, limit = 64 * scale;

// Signed distance to the nearest opposite pixel in each row. Extend both
// ends by one search radius so a wrapped coast does not acquire a vertical rim.
function horizontal(mask, width, height) {
  const columns = new Int16Array(width / scale * height);
  const pad = Math.min(limit, width);
  for (let y = 0; y < height; y++) {
    for (const forward of [true, false]) {
      let previous = 0, run = limit;
      for (let i = -pad; i < width; i++) {
        const x = forward ? i : width - 1 - i;
        const sign = mask[y * width + (x + width) % width] >= 128 ? 1 : -1;
        run = previous && sign !== previous ? 1 : Math.min(limit, run + 1);
        previous = sign;
        if (i % scale !== centre) continue;
        const at = (x - centre) / scale * height + y;
        if (forward || run < Math.abs(columns[at])) columns[at] = sign * run;
      }
    }
  }
  return columns;
}

// Exact Euclidean transform on the sampled grid. For each side of the coast,
// the lower envelope of dx² + (y - row)² gives the nearest opposite sample.
function encode(mask, width, height, output) {
  const columns = horizontal(mask, width * scale, height * scale);
  const rows = height * scale;
  const cost = new Float64Array(rows), start = new Float64Array(rows);
  const sites = new Int32Array(rows);
  for (let x = 0; x < width; x++) {
    const column = columns.subarray(x * rows, (x + 1) * rows);
    for (const sign of [1, -1]) {
      let last = -1;
      for (let q = 0; q < rows; q++) {
        cost[q] = Math.max(0, sign * column[q]) ** 2;
        let cut = -Infinity;
        while (last >= 0) {
          const p = sites[last];
          cut = (cost[q] + q*q - cost[p] - p*p) / (2 * (q - p));
          if (cut > start[last]) break;
          last--;
        }
        sites[++last] = q;
        start[last] = cut;
      }
      let k = 0;
      for (let y = centre; y < rows; y += scale) {
        if (sign * column[y] < 0) continue;
        while (k < last && start[k + 1] < y) k++;
        const p = sites[k];
        // The edge lies half a sample before the opposite pixel centre.
        const distance = (Math.sqrt(cost[p] + (y - p) ** 2) - 0.5) / scale;
        const value = Math.round(128 + sign * 2 * distance);
        output[(y - centre) / scale * width + x] = Math.max(0, Math.min(255, value));
      }
    }
  }
}

// Stack the masks only after measuring each world, so the poles do not wrap.
module.exports = async function distanceAtlas(beforeTerrain, afterTerrain, viewBox) {
  const [, , width, height] = viewBox;
  const size = width * height;
  const pixels = Buffer.alloc(2 * size);
  for (const [i, terrain] of [beforeTerrain, afterTerrain].entries()) {
    const shores = terrain.querySelector('#shores');
    assert(shores?.querySelector('path'), '缺少迁移底图海岸线');
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="' + viewBox.join(' ') +
      '" width="' + width * scale + '" height="' + height * scale + '">' + shores.outerHTML + '</svg>';
    const mask = await sharp(Buffer.from(svg)).extractChannel('alpha').raw().toBuffer();
    encode(mask, width, height, pixels.subarray(i * size, (i + 1) * size));
  }
  return sharp(pixels, {raw:{width, height:height * 2, channels:1}})
    .toColourspace('b-w').png({compressionLevel:9}).toBuffer();
};
