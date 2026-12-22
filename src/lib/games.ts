import type { Card } from './schema';
import type { CardState } from './state';
import { distanceKm, gapYears } from './atlas';

/** Oyunların kuralları ve soru üretimi. Çizim sayfalarda, puan burada. */

export function shuffled<T>(arr: readonly T[], rng: () => number): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Oyuna girecek kartlar: önce öğrenilenler. Yetmezse kolay kartlar eklenir;
 * zor ve henüz görülmemiş kartların cevabı oyunda ele verilmez.
 */
export function gamePool(
  states: readonly CardState[],
  ok: (c: Card) => boolean,
  min: number,
  rng: () => number,
): CardState[] {
  const usable = states.filter((s) => !s.suspended && s.card.label && ok(s.card));
  const learned = shuffled(
    usable.filter((s) => !s.isNew),
    rng,
  );
  if (learned.length >= min) return learned;
  const fresh = shuffled(
    usable.filter((s) => s.isNew),
    rng,
  ).sort((a, b) => (a.card.level ?? 2) - (b.card.level ?? 2));
  return [...learned, ...fresh.slice(0, min - learned.length)];
}

/* ---------- Yakın plan: ayrıntıdan tanı ---------- */

export interface CloseUpRound {
  card: Card;
  options: Card[];
  /** Yakınlaştırmanın odağı (yüzde) */
  fx: number;
  fy: number;
}

export const CLOSE_UP = { rounds: 5, seconds: 20, maxZoom: 7, best: 100, worst: 20 } as const;

export function closeUpRounds(states: readonly CardState[], rng: () => number): CloseUpRound[] {
  const pool = gamePool(states, (c) => !!c.image, 14, rng);
  const withImage = states.filter((s) => s.card.image && s.card.label);
  return shuffled(pool, rng)
    .slice(0, CLOSE_UP.rounds)
    .map(({ card }) => {
      // Çeldiriciler aynı alandan: portreyi haritadan ayırmak bilgi sayılmaz
      const near = shuffled(
        withImage.filter((s) => s.card.id !== card.id && s.card.domain === card.domain),
        rng,
      );
      const tags = new Set(card.tags);
      near.sort(
        (a, b) => b.card.tags.filter((t) => tags.has(t)).length - a.card.tags.filter((t) => tags.has(t)).length,
      );
      const options = near.slice(0, 3).map((s) => s.card);
      return {
        card,
        options: shuffled([card, ...options], rng),
        fx: 25 + rng() * 50,
        fy: 25 + rng() * 50,
      };
    });
}

/** Ne kadar erken tanırsan o kadar puan */
export function closeUpScore(elapsedMs: number, correct: boolean): number {
  if (!correct) return 0;
  const p = Math.min(1, Math.max(0, elapsedMs / (CLOSE_UP.seconds * 1000)));
  return Math.round(CLOSE_UP.best - p * (CLOSE_UP.best - CLOSE_UP.worst));
}

/** Zaman geçtikçe uzaklaşan görselin büyütmesi */
export function closeUpZoom(elapsedMs: number): number {
  const p = Math.min(1, Math.max(0, elapsedMs / (CLOSE_UP.seconds * 1000)));
  return CLOSE_UP.maxZoom ** (1 - p);
}

/* ---------- Zaman çizgisi: sıraya koy ---------- */

export const TIMELINE = { cards: 9, lives: 3 } as const;

/** Yılları birbirinden ayrılabilen, zamana yayılmış bir deste */
export function timelineDeck(states: readonly CardState[], rng: () => number): Card[] {
  const pool = gamePool(states, (c) => !!c.when, 34, rng);
  const out: Card[] = [];
  for (const { card } of shuffled(pool, rng)) {
    if (out.length > TIMELINE.cards) break;
    if (out.every((c) => gapYears(c.when!, card.when!) >= 4)) out.push(card);
  }
  return out;
}

/** Kart, sıralı dizide `slot` boşluğuna doğru oturuyor mu? */
export function fitsTimeline(line: readonly Card[], card: Card, slot: number): boolean {
  const y = card.when!.from;
  const before = line[slot - 1];
  const after = line[slot];
  return (!before || before.when!.from <= y) && (!after || after.when!.from >= y);
}

export function correctSlot(line: readonly Card[], card: Card): number {
  const i = line.findIndex((c) => c.when!.from > card.when!.from);
  return i < 0 ? line.length : i;
}

/* ---------- Nerede?: küreye iğne batır ---------- */

export const WHERE = { rounds: 5, best: 100 } as const;

export function whereRounds(states: readonly CardState[], rng: () => number): Card[] {
  const pool = gamePool(states, (c) => !!c.where, 30, rng);
  const out: Card[] = [];
  for (const { card } of shuffled(pool, rng)) {
    if (out.length === WHERE.rounds) break;
    const w = card.where!;
    // Aynı şehir art arda sorulmasın
    if (out.every((c) => distanceKm(c.where!.lat, c.where!.lon, w.lat, w.lon) > 250)) out.push(card);
  }
  return out;
}

/** 100 km içi tam puan; 2.000 km ötede yaklaşık üçte biri */
export function whereScore(km: number): number {
  if (km <= 100) return WHERE.best;
  return Math.round(WHERE.best * Math.exp(-(km - 100) / 1750));
}
