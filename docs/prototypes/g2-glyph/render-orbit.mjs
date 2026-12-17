// Bake the stock Glyph artwork once. The installed app sends just the PNG,
// so it can leave input, menus and streaming text on the existing SDK bridge.
import { writeFileSync } from 'node:fs';
import { createCanvas, ImageData } from '@napi-rs/canvas';
import { GlyphRaster, grayToRgba } from '@gabrielevierti/glyph';

const width = 256, height = 96;
const g = new GlyphRaster({ width, height, createCanvas, supersample: 4 });
const cx = width / 2, cy = height / 2;
const tau = 2 * Math.PI;
const sample = (n, point) => Array.from({ length: n + 1 }, (_, i) => point(i / n));

// The voice trace falls away into a star field at the edges of the tile.
for (const side of [-1, 1]) {
  for (let i = 0; i < 13; i++) {
    const x = cx + side * (70 + i * 4);
    const h = [1, 3, 6, 10, 5, 3, 6, 3, 1, 2, 1, 1, 1][i];
    g.line(x, cy - h + 1, x, cy + h - 1, { stroke: 12 - Math.floor(i / 1.5), width: 2 });
  }
}
for (const [x, y, r] of [[54, 20, 4], [83, 30, 2], [163, 11, 2], [190, 67, 5], [85, 81, 3]]) {
  g.polygon(sample(48, t => ({
    x: x + r * Math.cos(t * tau) ** 3, y: y + 1.4 * r * Math.sin(t * tau) ** 3,
  })), { fill: 15 });
}
for (const [x, y] of [[32, 63], [72, 70], [204, 20], [172, 77], [96, 9], [211, 62], [45, 34]]) {
  g.circle(x, y, 1, { fill: 9 });
}

// A tilted orbital plane, with the front arc passing over the globe.
const tilt = -0.32;
function orbit(start, end, radius, stroke, weight) {
  g.polyline(sample(120, t => {
    const angle = start + t * (end - start);
    const u = radius * Math.cos(angle), v = 13 * Math.sin(angle);
    return { x: cx + u * Math.cos(tilt) - v * Math.sin(tilt),
             y: cy + u * Math.sin(tilt) + v * Math.cos(tilt) };
  }), { stroke, width: weight });
}
orbit(Math.PI, tau, 63, 10, 1.4);
g.circle(cx, cy, 33, { fill: 0, stroke: 13, width: 1.7 });
// A family of curved parallels gives a shaded, three-dimensional silhouette.
for (let i = -8; i <= 8; i++) {
  const v = Math.sin(i * 0.177);
  const half = 32 * Math.sqrt(1 - v * v);
  g.polyline(sample(48, t => {
    const x = (t * 2 - 1) * half;
    const y = v * 32 + 0.3 * Math.sqrt(Math.max(0, half * half - x * x));
    return { x: cx + x * Math.cos(tilt) - y * Math.sin(tilt),
             y: cy + x * Math.sin(tilt) + y * Math.cos(tilt) };
  }), { stroke: 11 - i / 2, width: i < 0 ? 1.7 : 1.2 });
}
orbit(0, Math.PI, 63, 0, 6);
orbit(0, Math.PI, 63, 15, 2.3);
g.circle(178, 23, 3.5, { fill: 15 });

const canvas = createCanvas(width, height);
canvas.getContext('2d').putImageData(new ImageData(grayToRgba(g.toLevels()), width, height), 0, 0);
writeFileSync(new URL('../../../ci-glasses-app/src/glasses/orbit.png', import.meta.url), canvas.toBuffer('image/png'));
