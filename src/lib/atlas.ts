import type { Card, Domain, When } from './schema';

/**
 * Atlas'ın ortak geometrisi: çağ ölçeği, gökyüzü yerleşimi ve “aynı yıllarda” komşuluğu.
 * Çizimden bağımsızdır; Sky, Globe, Timeline ve oyunlar buradan beslenir.
 */

/* ---------- Çağ ölçeği ----------
   Tarih eşit aralıklı çizilirse kartların çoğu son iki yüzyıla sıkışır.
   Bu parçalı ölçek her çağa görülebilir bir pay verir. */

const STOPS: ReadonlyArray<readonly [year: number, t: number]> = [
  [-10000, 0],
  [-3000, 0.07],
  [-500, 0.17],
  [500, 0.29],
  [1500, 0.43],
  [1800, 0.61],
  [1900, 0.75],
  [1950, 0.87],
  [2030, 1],
];

export const ERA_RINGS = [-500, 500, 1500, 1800, 1900, 1950] as const;

/** Yıl → 0–1 arası konum */
export function eraT(year: number): number {
  if (year <= STOPS[0][0]) return 0;
  for (let i = 1; i < STOPS.length; i++) {
    const [y1, t1] = STOPS[i];
    if (year <= y1) {
      const [y0, t0] = STOPS[i - 1];
      return t0 + ((year - y0) / (y1 - y0)) * (t1 - t0);
    }
  }
  return 1;
}

/** 0–1 arası konum → yıl */
export function eraYear(t: number): number {
  if (t <= 0) return STOPS[0][0];
  for (let i = 1; i < STOPS.length; i++) {
    const [y1, t1] = STOPS[i];
    if (t <= t1) {
      const [y0, t0] = STOPS[i - 1];
      return Math.round(y0 + ((t - t0) / (t1 - t0)) * (y1 - y0));
    }
  }
  return STOPS[STOPS.length - 1][0];
}

export function yearText(y: number): string {
  return y < 0 ? `MÖ ${-y}` : String(y);
}

/** "1453", "yaklaşık 1450", "1508–1512", "MÖ 500–400" */
export function whenText(w: When): string {
  const body =
    w.to === undefined || w.to === w.from
      ? yearText(w.from)
      : w.from < 0 && w.to < 0
        ? `MÖ ${-w.from}–${-w.to}`
        : `${yearText(w.from)}–${yearText(w.to)}`;
  return w.approx ? `yaklaşık ${body}` : body;
}

export function midYear(w: When): number {
  return w.to === undefined ? w.from : Math.round((w.from + w.to) / 2);
}

/** Geçmişe gidildikçe “aynı yıllar” genişler: 1950'lerde ±3, 1500'lerde ±20, MÖ 400'de ±95 yıl */
export function eraWindow(year: number): number {
  return Math.max(3, Math.round((2030 - year) * 0.039));
}

/** İki olay arasındaki boşluk (yıl); aralıklar örtüşüyorsa 0 */
export function gapYears(a: When, b: When): number {
  const a1 = a.to ?? a.from;
  const b1 = b.to ?? b.from;
  if (a.from <= b1 && b.from <= a1) return 0;
  return a.from > b1 ? a.from - b1 : b.from - a1;
}

/** Aynı yıllarda dünyada olup bitenler: önce başka alanlar, sonra zamanca yakınlık */
export function contemporaries<T extends { card: Card }>(card: Card, all: readonly T[], limit = 3): T[] {
  const w = card.when;
  if (!w) return [];
  const span = eraWindow(midYear(w));
  return all
    .filter((s) => s.card.id !== card.id && s.card.when && s.card.label && gapYears(w, s.card.when) <= span)
    .map((s) => ({
      s,
      score:
        gapYears(w, s.card.when!) / span +
        (s.card.domain === card.domain ? 1 : 0) +
        (s.card.where && card.where && s.card.where.name === card.where.name ? 0.6 : 0),
    }))
    .sort((a, b) => a.score - b.score || a.s.card.id.localeCompare(b.s.card.id))
    .slice(0, limit)
    .map((x) => x.s);
}

/* ---------- Gökyüzü yerleşimi ---------- */

/** Diskteki dilim sırası: yakın alanlar yan yana durur */
export const SKY_ORDER: readonly Domain[] = [
  'tarih',
  'siyaset-toplum',
  'ekonomi',
  'felsefe',
  'edebiyat',
  'sanat',
  'muzik-sinema',
  'cografya',
  'bilim',
  'teknoloji',
];

/** Disk yarıçapına oranla halkalar */
export const SKY_R = {
  /** Ortadaki düğmenin kenarı */
  hub: 0.315,
  inner: 0.36,
  outer: 0.775,
  /** Tarihi olmayan kavramlar */
  timeless: 0.825,
  names: 0.895,
  rim: 0.945,
} as const;

export const SECTOR = (Math.PI * 2) / SKY_ORDER.length;

export function eraRadius(year: number): number {
  return SKY_R.inner + eraT(year) * (SKY_R.outer - SKY_R.inner);
}

function hash01(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  h ^= h >>> 15;
  h = Math.imul(h, 2246822507);
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

export interface StarPos {
  /** Disk yarıçapı 1 iken, merkeze göre konum */
  x: number;
  y: number;
  angle: number;
  radius: number;
}

/**
 * Her kart bir yıldız: açı alanı, yarıçap çağı gösterir (merkez en eski).
 * Aynı kartlar her cihazda aynı yere düşer; çakışanlar dilimleri içinde birbirini iter.
 */
export function skyLayout(cards: readonly Card[]): Map<string, StarPos> {
  const out = new Map<string, StarPos>();
  const pad = 0.05;
  SKY_ORDER.forEach((domain, k) => {
    const lo = k * SECTOR + pad;
    const hi = (k + 1) * SECTOR - pad;
    const list = cards
      .filter((c) => c.domain === domain)
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((c, i) => {
        const home = c.when ? eraRadius(midYear(c.when)) : SKY_R.timeless;
        const u = (i * 0.61803398875 + hash01(c.id) * 0.22) % 1;
        return { id: c.id, a: lo + u * (hi - lo), r: home, home, slack: c.when ? 0.028 : 0.012 };
      });
    const min = 0.062;
    for (let step = 0; step < 90; step++) {
      for (let i = 0; i < list.length; i++) {
        for (let j = i + 1; j < list.length; j++) {
          const p = list[i];
          const q = list[j];
          const rm = (p.r + q.r) / 2;
          const da = (q.a - p.a) * rm;
          const dr = q.r - p.r;
          const d = Math.hypot(da, dr) || 1e-4;
          if (d >= min) continue;
          const push = ((min - d) / d) * 0.35;
          const pa = (da * push + (da === 0 ? 0.002 : 0)) / rm;
          p.a -= pa;
          q.a += pa;
          p.r -= dr * push * 0.6;
          q.r += dr * push * 0.6;
        }
      }
      for (const p of list) {
        p.a = Math.min(hi, Math.max(lo, p.a));
        p.r = Math.min(p.home + p.slack, Math.max(p.home - p.slack, p.r));
      }
    }
    for (const p of list) {
      out.set(p.id, { angle: p.a, radius: p.r, x: Math.cos(p.a) * p.r, y: Math.sin(p.a) * p.r });
    }
  });
  return out;
}

/** Takımyıldız çizgileri: noktaları en kısa toplam uzunlukla birleştiren ağaç (Prim) */
export function constellation(ids: readonly string[], pos: Map<string, StarPos>): Array<[string, string]> {
  const nodes = ids.filter((id) => pos.has(id));
  if (nodes.length < 2) return [];
  const dist = (a: string, b: string) => Math.hypot(pos.get(a)!.x - pos.get(b)!.x, pos.get(a)!.y - pos.get(b)!.y);
  const edges: Array<[string, string]> = [];
  const best = new Map(nodes.slice(1).map((n) => [n, { from: nodes[0], d: dist(nodes[0], n) }]));
  while (best.size) {
    let pick = '';
    let d = Infinity;
    for (const [n, b] of best) if (b.d < d) [pick, d] = [n, b.d];
    edges.push([best.get(pick)!.from, pick]);
    best.delete(pick);
    for (const [n, b] of best) {
      const nd = dist(pick, n);
      if (nd < b.d) best.set(n, { from: pick, d: nd });
    }
  }
  return edges;
}

/* ---------- Yeryüzü ---------- */

/** İki nokta arasındaki büyük daire uzaklığı (km) */
export function distanceKm(aLat: number, aLon: number, bLat: number, bLon: number): number {
  const rad = Math.PI / 180;
  const dLat = (bLat - aLat) * rad;
  const dLon = (bLon - aLon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(aLat * rad) * Math.cos(bLat * rad) * Math.sin(dLon / 2) ** 2;
  return 12742 * Math.asin(Math.min(1, Math.sqrt(h)));
}
