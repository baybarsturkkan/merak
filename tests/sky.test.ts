import { describe, expect, it } from 'vitest';
import { orbitLayout, project, recallRadius, RING, SECTOR, SKY_ORDER, starRadius, crowding } from '../src/lib/orbit';
import { impactAt, rayPath, SHADOW } from '../src/components/blackhole';
import { DOMAINS } from '../src/lib/schema';
import { card } from './helpers';

const cards = DOMAINS.flatMap((d) =>
  Array.from({ length: 25 }, (_, i) => card(`${d}-${String(i + 1).padStart(4, '0')}`)),
);

describe('yörüngeler', () => {
  it('her yıldız kendi alanının diliminde durur ve yeri hep aynıdır', () => {
    const a = orbitLayout(cards);
    const b = orbitLayout([...cards].reverse());
    expect(a.size).toBe(cards.length);
    for (const c of cards) {
      expect(Math.floor(a.get(c.id)!.angle / SECTOR)).toBe(SKY_ORDER.indexOf(c.domain));
      expect(b.get(c.id)).toEqual(a.get(c.id));
    }
  });

  it('hatırlama olasılığı düştükçe yıldız karadeliğe yaklaşır, hiçbir zaman içine girmez', () => {
    let last = Infinity;
    for (let r = 1; r >= 0; r -= 0.05) {
      const x = recallRadius(r, 0.16, 0.9);
      expect(x).toBeLessThanOrEqual(last);
      expect(x).toBeGreaterThan(0.16);
      last = x;
    }
    expect(recallRadius(1, 0.16, 0.9)).toBeCloseTo(RING.outer);
  });

  it('tekrar vakti gelen yıldız kesikli çizginin içinde, gelmeyen dışındadır', () => {
    const line = recallRadius(0.9, 0.16, 0.9);
    for (const spread of [-1, 0, 1]) {
      // Yuvarlama yüzünden olasılık hedefin bir tık üstünde ya da altında kalabilir
      expect(starRadius(0.905, true, spread, 0.9, 0.16)).toBeLessThan(line);
      expect(starRadius(0.895, false, spread, 0.9, 0.16)).toBeGreaterThan(line);
    }
  });

  it('karadeliğin tam arkasındaki yıldızın ışığı deliğin çevresinden dolanır', () => {
    const cam = { flat: 0.2, spin: 0, R: 500, rs: 30 };
    const behind = project(cam, Math.PI / 2, 0.4);
    expect(Math.hypot(behind.x, behind.y)).toBeGreaterThan(30 * SHADOW);
    const front = project(cam, -Math.PI / 2, 0.4);
    expect(front.y).toBeGreaterThan(0);
    expect(front.scale).toBeGreaterThan(behind.scale);
  });
});

describe('ışığın yolu', () => {
  const end = (b: number) => rayPath(b, 600).at(-1);

  it('gölgenin kenarından yakın geçen ışık yutulur, uzak geçen kaçar', () => {
    expect(end(SHADOW - 0.01)).toBeCloseTo(1.2);
    expect(end(SHADOW + 0.05)).toBe(0);
    expect(impactAt(0.4, 10)).toBeCloseTo(SHADOW);
  });

  it('uzaktan geçen ışık Einstein’ın hesapladığı kadar sapar', () => {
    // Zayıf alanda sapma 2·rs/b; ikinci mertebe düzeltmesi 15π/16·(rs/b)²
    const b = 40;
    const path = rayPath(b, 60_000);
    const phi = (path.findIndex((u, i) => i > 0 && u === 0) / 59_999) * Math.PI * 3;
    expect(phi - Math.PI).toBeCloseTo(2 / b + ((15 * Math.PI) / 16) * (1 / b) ** 2, 3);
  });
});

describe('kalabalık gökyüzü', () => {
  it('seyrekken ışımalar tam, yığılınca küçük; yayılınca yeniden büyür', () => {
    const spread = Array.from({ length: 20 }, (_, i) => 0.62 + i * 0.017);
    const pile = Array.from({ length: 20 }, () => 0.55);
    expect(crowding([0.7], 160, 0.7)).toBe(1);
    expect(crowding(spread, 550, 0.6)).toBe(1);
    expect(crowding(pile, 550, 0.6)).toBeLessThan(0.8);
    expect(crowding(pile, 170, 0.7)).toBeCloseTo(0.3);
    expect(crowding(pile, 550, 0.6)).toBeLessThan(crowding(spread, 550, 0.6));
  });
});
