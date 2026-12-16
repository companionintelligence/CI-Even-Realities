// Regenerate after npm ci in ../../prototypes/g2-glyph. Stock firmware, 4-bit.
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
const resolve = createRequire(new URL('../../prototypes/g2-glyph/package.json', import.meta.url));
const { createCanvas, ImageData } = resolve('@napi-rs/canvas');
const { GlyphRaster, grayToRgba } =
  await import('../../prototypes/g2-glyph/node_modules/@gabrielevierti/glyph/lib/glyph.js');
const width = 144,
  height = 96;
const g = new GlyphRaster({ width, height, createCanvas, supersample: 4 });
const pt = (x, y) => ({ x, y });
const line = (x, y, x2, y2, stroke = 13, weight = 1.25) => g.line(x, y, x2, y2, { stroke, width: weight });
for (let i = 0; i < 23; i++) {
  const a = (i / 22) * Math.PI;
  const l = 29 + (i % 2 === 1 ? 0 : 4);
  line(
    81 + 25 * Math.cos(a),
    52 - 25 * Math.sin(a),
    81 + l * Math.cos(a),
    52 - l * Math.sin(a),
    i % 2 ? 7 : 12,
  );
}
for (let y = -19; y <= 4; y += 2) {
  const dx = Math.sqrt(390 - y * y);
  line(81 - dx, 52 + y, 81 + dx, 52 + y, 15, 1.48);
}
const ridges = [
  [
    [5, 56],
    [21, 43],
    [38, 49],
    [50, 39],
    [75, 60],
    [110, 44],
    [139, 57],
  ],
  [
    [4, 64],
    [38, 49],
    [56, 60],
    [67, 55],
    [91, 65],
    [124, 49],
    [140, 56],
  ],
  [
    [12, 70],
    [33, 65],
    [57, 72],
    [76, 67],
    [95, 72],
    [119, 62],
    [132, 65],
  ],
];
for (const [i, ridge] of ridges.entries()) {
  const p = ridge.map(([x, y]) => pt(x, y));
  g.polygon([...p, pt(144, 92), pt(0, 92)], { fill: 0 });
  g.polyline(p, { stroke: [9, 15, 13][i], width: 1.6 });
  for (let k = 1; k <= (i === 2 ? 2 : 3); k++) {
    g.polyline(
      p.map(({ x, y }) => pt(x + (71 - x) * 0.065 * k, y + 3.4 * k)),
      { stroke: Math.max(4, 11 - k * 2), width: 1.05 },
    );
  }
}
for (const [x, y, r] of [
  [17, 26, 3],
  [120, 16, 2],
  [34, 18, 1],
  [127, 35, 1],
  [57, 11, 1],
  [111, 28, 1],
]) {
  if (r === 1) g.circle(x, y, 1, { fill: 10 });
  else {
    line(x - r, y, x + r, y, 15);
    line(x, y - r - 1, x, y + r + 1, 15);
  }
}
const canvas = createCanvas(width, height);
canvas.getContext('2d').putImageData(new ImageData(grayToRgba(g.toLevels()), width, height), 0, 0);
writeFileSync(new URL('ridge.png', import.meta.url), canvas.toBuffer('image/png'));
