import type { Card, Domain } from './schema';

/**
 * Gökyüzünün geometrisi: ortada karadelik (unutmak), çevresinde yörüngeler.
 * Açı alanı, karadeliğe uzaklık hatırlama olasılığını gösterir. Çizimden bağımsızdır.
 */

/** Dilim sırası: yakın alanlar yan yana durur */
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

export const SECTOR = (Math.PI * 2) / SKY_ORDER.length;

/** Gökada yarıçapına oranla halkalar */
export const RING = {
  /** Az önce hatırlanan yıldızın yörüngesi */
  outer: 0.82,
  /** Tekrar çizgisi: yıldızların çoğu %90–100 arasındadır, onlara geniş bir kuşak kalsın */
  line: 0.6,
  /** Henüz öğrenilmemiş kartların toz kuşağı */
  dust: [0.885, 0.985],
  names: 1.07,
} as const;

export function hash01(s: string): number {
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

export interface Orbit {
  /** Gökada düzlemindeki açı */
  angle: number;
  /** −1…1: yarıçapta küçük oynama, yıldızlar tek çizgide dizilmesin */
  spread: number;
  /** −1…1: düzlemin altında ya da üstünde olma */
  lift: number;
}

/** Aynı kart her cihazda aynı yönde durur; alan içinde yıldızlar eşit aralıkla dağılır */
export function orbitLayout(cards: readonly Card[]): Map<string, Orbit> {
  const out = new Map<string, Orbit>();
  const pad = 0.045;
  SKY_ORDER.forEach((domain, k) => {
    const list = cards.filter((c) => c.domain === domain).sort((a, b) => a.id.localeCompare(b.id));
    list.forEach((c, i) => {
      const u = (i * 0.61803398875 + 0.5) % 1;
      out.set(c.id, {
        angle: k * SECTOR + pad + u * (SECTOR - 2 * pad),
        spread: hash01(c.id) * 2 - 1,
        lift: hash01(`${c.id}↑`) * 2 - 1,
      });
    });
  });
  return out;
}

/**
 * Hatırlama olasılığı → karadeliğe uzaklık. `core`: karadeliğin gökada yarıçapına oranı.
 * Hedefin üstü dış kuşağa, altı çizgi ile karadelik arasına yayılır.
 */
export function recallRadius(recall: number, core: number, target: number): number {
  if (recall >= target) return RING.line + (RING.outer - RING.line) * Math.min(1, (recall - target) / (1 - target));
  const inner = core * 1.35;
  const x = Math.max(0, (recall - 0.1) / (target - 0.1));
  return inner + (RING.line - inner) * x ** 1.2;
}

/**
 * Işımaların payı: aynı yere yıldız doldukça küçülür ki her nokta (her kart) tek başına seçilebilsin.
 * `radii`: bir alanın birlikte duran yıldızları; uzun bir aradan sonra hepsi aynı yarıçapa yığılır.
 */
export function crowding(radii: readonly number[], R: number, flat: number): number {
  if (radii.length < 2) return 1;
  const sorted = [...radii].sort((a, b) => a - b);
  const lo = sorted[Math.floor((sorted.length - 1) * 0.1)];
  const hi = sorted[Math.ceil((sorted.length - 1) * 0.9)];
  const half = Math.max(0.05, (hi - lo) / 2);
  const area = SECTOR * (lo + hi) * half * R * R * flat;
  return Math.min(1, Math.max(0.3, Math.sqrt(area / sorted.length) / 26));
}

/**
 * Yıldızın yarıçapı. Tekrar çizgisi kesindir: vadesi gelen yıldız çizginin içinde,
 * gelmeyen dışında durur.
 */
export function starRadius(recall: number, due: boolean, spread: number, target: number, core: number): number {
  const line = RING.line;
  const r = recallRadius(recall, core, target) + spread * 0.028;
  return due ? Math.min(r, line - 0.022 - (spread + 1) * 0.006) : Math.max(r, line + 0.022 + (spread + 1) * 0.02);
}

export interface Camera {
  /** Gökada düzleminin görünen basıklığı: 1 tepeden, 0 yandan */
  flat: number;
  /** Dönme açısı */
  spin: number;
  /** Gökada yarıçapı (piksel) */
  R: number;
  /** Karadeliğin Schwarzschild yarıçapı (piksel) */
  rs: number;
}

export interface Projected {
  x: number;
  y: number;
  /** Yakındaki büyük, uzaktaki küçük */
  scale: number;
  /** −1 en yakın, 1 en uzak */
  depth: number;
}

/** Yörünge düzlemindeki noktayı ekrana taşır; karadeliğin arkasındakiler ışık bükülmesiyle dışarı itilir */
export function project(cam: Camera, angle: number, radius: number, lift = 0): Projected {
  const a = angle + cam.spin;
  const tilt = Math.sqrt(1 - cam.flat * cam.flat);
  const far = Math.sin(a) * radius;
  const depth = far * tilt - lift * cam.flat * 0.03;
  const scale = 1 / (1 + depth * 0.22);
  let x = Math.cos(a) * radius * cam.R * scale;
  let y = -(far * cam.flat + lift * 0.03 * tilt) * cam.R * scale;
  if (depth > 0) {
    // Einstein yarıçapı: arkadaki ışık deliğin çevresinden dolanır
    const e2 = 0.9 * cam.rs * depth * cam.R;
    const d = Math.hypot(x, y) || 1;
    const k = (d + Math.sqrt(d * d + 4 * e2 * Math.exp(-d / (cam.rs * 9)))) / 2 / d;
    x *= k;
    y *= k;
  }
  return { x, y, scale, depth };
}
