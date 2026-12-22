import type { Card, When } from './schema';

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

/* ---------- Yeryüzü ---------- */

/** İki nokta arasındaki büyük daire uzaklığı (km) */
export function distanceKm(aLat: number, aLon: number, bLat: number, bLon: number): number {
  const rad = Math.PI / 180;
  const dLat = (bLat - aLat) * rad;
  const dLon = (bLon - aLon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(aLat * rad) * Math.cos(bLat * rad) * Math.sin(dLon / 2) ** 2;
  return 12742 * Math.asin(Math.min(1, Math.sqrt(h)));
}
