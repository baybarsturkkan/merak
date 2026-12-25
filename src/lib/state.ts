import {
  DEFAULT_SETTINGS,
  SETTING_LIMITS,
  type AppEvent,
  type Card,
  type Domain,
  type Game,
  type Reading,
  type ReviewEvent,
  type Settings,
} from './schema';
import { makeScheduler, replay, State, type FSRS, type Memory } from './srs';
import { studyDay } from './dates';

export interface CardState {
  card: Card;
  fsrs: Memory;
  reviews: ReviewEvent[];
  isNew: boolean;
  suspended: boolean;
  flag?: string;
  curiosity?: 1 | 2 | 3;
}

export interface ReadingView extends Reading {
  cardIds: string[];
  addedTs: string;
}

export interface Derived {
  states: CardState[];
  byId: Map<string, CardState>;
  /** Tüm tekrar olayları, zaman sırasıyla (silinmiş kartlarınkiler dahil) */
  reviews: ReviewEvent[];
  readings: ReadingView[];
  settings: Settings;
  scheduler: FSRS;
  /** Ham ortalama (İstatistik'te gösterilir) */
  domainCuriosity: Partial<Record<Domain, number>>;
  /** Yumuşatılmış merak: kart seçiminde kullanılır, tek puan bir alanı geri plana atamaz */
  domainInterest: Partial<Record<Domain, number>>;
  /** Ön testte zorluk düzeyine göre bilme oranı; yeni kartların zorluğunu ayarlar */
  knownByLevel: Record<1 | 2 | 3, number>;
  games: GameResult[];
}

export interface GameResult {
  game: Game;
  score: number;
  max: number;
  ts: string;
}

/** Hiç puan yokken varsayılan merak ve bu varsayımın kaç puana bedel olduğu */
const CURIOSITY_PRIOR = 2;
const CURIOSITY_PRIOR_WEIGHT = 4;

/** Zorluk düzeyine göre başlangıç tahmini: kolay kartların çoğu zaten bilinir */
const KNOWN_PRIOR = { 1: 0.65, 2: 0.4, 3: 0.15 } as const;
const KNOWN_PRIOR_WEIGHT = 4;

/** Kart başına FSRS sonucu: her notta tüm geçmiş yeniden hesaplanmasın */
const replayCache = new Map<string, { key: string; fsrs: Memory }>();

function cachedReplay(f: FSRS, retention: number, cardId: string, rs: ReviewEvent[]): Memory {
  if (rs.length === 0) return replay(f, rs);
  const key = `${retention}|${rs.map((r) => r.id + r.rating).join()}`;
  const hit = replayCache.get(cardId);
  if (hit?.key === key) return hit.fsrs;
  const fsrs = replay(f, rs);
  replayCache.set(cardId, { key, fsrs });
  return fsrs;
}

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

function clamp(v: number, [lo, hi]: [number, number]): number {
  return Math.min(hi, Math.max(lo, v));
}

export function sortEvents(events: AppEvent[]): AppEvent[] {
  const unique = new Map<string, AppEvent>();
  for (const e of events) if (!unique.has(e.id)) unique.set(e.id, e);
  return [...unique.values()].sort((a, b) => cmp(a.ts, b.ts) || cmp(a.id, b.id));
}

/**
 * Saati ileri bir cihazın yazdığı, tarihi gelecekte kalan kayıtlar: sayılırsa kart yıllar sonrasına atılır.
 * Bu cihazın saati geri kaldıysa sorulmamalı: o zaman doğru kayıtlar da “gelecekte” görünür.
 */
export function futureEvents(events: readonly AppEvent[], now = Date.now()): AppEvent[] {
  const limit = new Date(now + 36 * 3600_000).toISOString();
  return events.filter((e) => e.ts > limit);
}

/** Kartlar + olay günlüğü → uygulamanın tüm durumu */
export function derive(cards: Card[], events: AppEvent[]): Derived {
  const sorted = sortEvents(events);

  const settings: Settings = { ...DEFAULT_SETTINGS };
  const cancelled = new Set<string>();
  for (const e of sorted) {
    if (e.type === 'tekrar-iptal') cancelled.add(e.eventId);
    if (e.type === 'ayar') settings[e.key] = clamp(e.value, SETTING_LIMITS[e.key]);
  }
  const scheduler = makeScheduler(settings.retention);

  const cardMap = new Map<string, Card>();
  for (const c of cards) if (!cardMap.has(c.id)) cardMap.set(c.id, c);

  const reviewsByCard = new Map<string, ReviewEvent[]>();
  const reviews: ReviewEvent[] = [];
  const suspended = new Set<string>();
  const flags = new Map<string, string>();
  const readings = new Map<string, ReadingView>();
  const games: GameResult[] = [];

  for (const e of sorted) {
    switch (e.type) {
      case 'tekrar': {
        if (cancelled.has(e.id)) break;
        reviews.push(e);
        const list = reviewsByCard.get(e.cardId) ?? [];
        list.push(e);
        reviewsByCard.set(e.cardId, list);
        break;
      }
      case 'askiya-al':
        suspended.add(e.cardId);
        break;
      case 'geri-al':
        suspended.delete(e.cardId);
        break;
      case 'isaret':
        flags.set(e.cardId, e.note);
        break;
      case 'isaret-cozuldu':
        flags.delete(e.cardId);
        break;
      case 'okuma': {
        const prev = readings.get(e.reading.id);
        readings.set(e.reading.id, { ...e.reading, cardIds: [], addedTs: prev?.addedTs ?? e.ts });
        break;
      }
      case 'okuma-sil':
        readings.delete(e.readingId);
        break;
      case 'oyun':
        games.push({ game: e.game, score: e.score, max: e.max, ts: e.ts });
        break;
      case 'tekrar-iptal':
      case 'ayar':
        break;
    }
  }

  const states: CardState[] = [];
  for (const card of cardMap.values()) {
    const rs = reviewsByCard.get(card.id) ?? [];
    const curiosity = [...rs].reverse().find((r) => r.curiosity)?.curiosity;
    const fsrsCard = cachedReplay(scheduler, settings.retention, card.id, rs);
    states.push({
      card,
      fsrs: fsrsCard,
      reviews: rs,
      isNew: rs.length === 0,
      suspended: suspended.has(card.id),
      flag: flags.get(card.id),
      curiosity,
    });
    const rid = card.source?.readingId;
    if (rid && readings.has(rid)) readings.get(rid)!.cardIds.push(card.id);
  }

  const curSum = new Map<Domain, { sum: number; n: number }>();
  for (const s of states) {
    if (!s.curiosity) continue;
    const c = curSum.get(s.card.domain) ?? { sum: 0, n: 0 };
    c.sum += s.curiosity;
    c.n++;
    curSum.set(s.card.domain, c);
  }
  const domainCuriosity: Partial<Record<Domain, number>> = {};
  const domainInterest: Partial<Record<Domain, number>> = {};
  for (const [d, { sum, n }] of curSum) {
    domainCuriosity[d] = sum / n;
    domainInterest[d] = (sum + CURIOSITY_PRIOR * CURIOSITY_PRIOR_WEIGHT) / (n + CURIOSITY_PRIOR_WEIGHT);
  }

  const known = { 1: [0, 0], 2: [0, 0], 3: [0, 0] } as Record<1 | 2 | 3, [number, number]>;
  for (const s of states) {
    const first = s.reviews[0];
    if (first?.phase !== 'ontest') continue;
    const k = known[s.card.level ?? 2];
    k[0]++;
    if (first.rating >= 2) k[1]++;
  }
  const knownRate = (l: 1 | 2 | 3) =>
    (known[l][1] + KNOWN_PRIOR[l] * KNOWN_PRIOR_WEIGHT) / (known[l][0] + KNOWN_PRIOR_WEIGHT);

  return {
    states,
    byId: new Map(states.map((s) => [s.card.id, s])),
    reviews,
    readings: [...readings.values()].sort((a, b) => b.date.localeCompare(a.date) || b.addedTs.localeCompare(a.addedTs)),
    settings,
    scheduler,
    domainCuriosity,
    domainInterest,
    knownByLevel: { 1: knownRate(1), 2: knownRate(2), 3: knownRate(3) },
    games,
  };
}

/** Bugün ilk kez gösterilen (ön testi yapılan) kart sayısı */
export function introducedToday(reviews: ReviewEvent[], now: Date): number {
  const today = studyDay(now);
  const ids = new Set<string>();
  for (const r of reviews) {
    if (r.phase === 'ontest' && studyDay(new Date(r.ts)) === today) ids.add(r.cardId);
  }
  return ids.size;
}

export type CardPhase = 'yeni' | 'ogreniliyor' | 'tekrar' | 'olgun';

/** Kartın durumu: olgun = kararlılığı 21 günü aşmış */
export function cardPhase(s: CardState): CardPhase {
  if (s.isNew) return 'yeni';
  if (s.fsrs.state === State.Learning || s.fsrs.state === State.Relearning) return 'ogreniliyor';
  return s.fsrs.stability >= 21 ? 'olgun' : 'tekrar';
}

export const PHASE_LABELS: Record<CardPhase, string> = {
  yeni: 'Yeni',
  ogreniliyor: 'Öğreniliyor',
  tekrar: 'Tekrarda',
  olgun: 'Olgun',
};
