import { geoContains, geoOrthographic } from 'd3-geo';
import { feature } from 'topojson-client';
import { describe, expect, it } from 'vitest';
import land110 from 'world-atlas/land-110m.json';
import { mulberry32 } from '../src/lib/srs';
import { facing, makeLoop, toVectors, traceLine, traceLoop, type Pen } from '../src/lib/sphere';

const land = (feature(land110 as never, (land110 as never as { objects: { land: never } }).objects.land) as any).features[0];
const loops = land.geometry.coordinates.flat().map(makeLoop);

/** Çizilen yolu çokgen olarak toplar; yaylar ikişer derecelik kirişlere bölünür */
function recorder() {
  const paths: [number, number][][] = [];
  const pen: Pen = {
    moveTo: (x, y) => void paths.push([[x, y]]),
    lineTo: (x, y) => void paths.at(-1)!.push([x, y]),
    closePath: () => {},
    arc: (cx, cy, r, a0, a1) => {
      const steps = Math.ceil(Math.abs(a1 - a0) / 0.035);
      for (let i = 0; i <= steps; i++) {
        const a = a0 + ((a1 - a0) * i) / steps;
        paths.at(-1)!.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
      }
    },
  };
  /** “evenodd” kuralıyla boyanan bölgede mi? */
  const inside = (x: number, y: number) => {
    let odd = false;
    for (const p of paths) {
      for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
        const [[xi, yi], [xj, yj]] = [p[i], p[j]];
        if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) odd = !odd;
      }
    }
    return odd;
  };
  return { pen, paths, inside };
}

describe('küre çizimi', () => {
  /** Ekrandaki boyuyla: yarım pikselden kısa adımlar çizilmez */
  const disc = { c: 300, r: 280 };
  const rnd = mulberry32(7);
  const place = (): [number, number] => [rnd() * 360 - 180, (Math.asin(rnd() * 2 - 1) * 180) / Math.PI];

  it('noktaları d3-geo ile aynı yere düşürür', () => {
    for (let i = 0; i < 200; i++) {
      const [view, at] = [place(), place()];
      const f = facing(...view);
      const [x, y, z] = toVectors([at]);
      const depth = f[6] * x + f[7] * y + f[8] * z;
      const [ex, ey] = geoOrthographic().rotate([-view[0], -view[1]]).scale(100).translate([0, 0])(at)!;
      expect(100 * (f[0] * x + f[1] * y + f[2] * z)).toBeCloseTo(ex, 3);
      expect(-100 * (f[3] * x + f[4] * y + f[5] * z)).toBeCloseTo(ey, 3);
      expect(Math.abs(depth)).toBeLessThanOrEqual(1.000001);
    }
  });

  it('hangi yönden bakılırsa bakılsın kara kara, deniz deniz boyanır', () => {
    let checked = 0;
    let behind = 0;
    // Elle yazılan bakışların çoğunda kürenin tam arkası büyük bir kara parçasının içindedir
    const views = [...Array.from({ length: 34 }, place), [-145, -30], [-80, 10], [90, -45], [0, 90], [0, -90], [100, -5]] as [number, number][];
    for (const view of views) {
      const back: [number, number] = [view[0] > 0 ? view[0] - 180 : view[0] + 180, -view[1]];
      if (geoContains(land, back)) behind++;
      const f = facing(...view);
      const { pen, inside } = recorder();
      for (const l of loops) traceLoop(pen, l, f, disc);
      for (let i = 0; i < 24; i++) {
        const at = place();
        const [x, y, z] = toVectors([at]);
        if (f[6] * x + f[7] * y + f[8] * z < 0.12) continue;
        // Kıyıya çok yakın noktada kiriş ile yay ayrışabilir
        const truth = geoContains(land, at);
        if ([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => geoContains(land, [at[0] + a, at[1] + b]) !== truth)) continue;
        checked++;
        const px = disc.c + disc.r * (f[0] * x + f[1] * y + f[2] * z);
        const py = disc.c - disc.r * (f[3] * x + f[4] * y + f[5] * z);
        expect(inside(px, py), `${view} → ${at}`).toBe(truth);
      }
    }
    expect(checked).toBeGreaterThan(200);
    expect(behind).toBeGreaterThan(5);
  });

  it('açık çizgi yalnızca ön yüzde çizilir ve kenarda kesilir', () => {
    const { pen, paths } = recorder();
    const equator = toVectors(Array.from({ length: 73 }, (_, i) => [i * 5 - 180, 0]));
    traceLine(pen, equator, facing(2, 0), { c: 0, r: 1 });
    expect(paths).toHaveLength(1);
    const xs = paths[0].map(([x]) => x);
    expect(Math.min(...xs)).toBeCloseTo(-1, 2);
    expect(Math.max(...xs)).toBeCloseTo(1, 2);
    expect(xs).toEqual([...xs].sort((a, b) => a - b));
  });
});
