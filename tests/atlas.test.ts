import { describe, expect, it } from 'vitest';
import {
  contemporaries,
  distanceKm,
  eraT,
  eraYear,
  gapYears,
  whenText,
} from '../src/lib/atlas';
import {
  closeUpRounds,
  closeUpScore,
  correctSlot,
  fitsTimeline,
  gamePool,
  timelineDeck,
  whereRounds,
  whereScore,
} from '../src/lib/games';
import { cleanCode, CODE_LENGTH, makeCode, seal, showCode, unseal } from '../src/lib/pair';
import { firstAt, googleCalendarUrl, reminderIcs } from '../src/lib/reminder';
import { mulberry32 } from '../src/lib/srs';
import { derive } from '../src/lib/state';
import { CardSchema } from '../src/lib/schema';
import { card, ev, review } from './helpers';

const dated = (id: string, from: number, extra = {}) => card(id, { label: `Olay ${id}`, when: { from }, ...extra });

describe('çağ ölçeği', () => {
  it('sırayı korur ve tersi alınabilir', () => {
    const years = [-9500, -3200, -399, 476, 1071, 1453, 1789, 1905, 1969, 2022];
    const ts = years.map(eraT);
    for (let i = 1; i < ts.length; i++) expect(ts[i]).toBeGreaterThan(ts[i - 1]);
    for (const y of years) expect(Math.abs(eraYear(eraT(y)) - y)).toBeLessThanOrEqual(1);
  });

  it('tarihi Türkçe yazar', () => {
    expect(whenText({ from: 1453 })).toBe('1453');
    expect(whenText({ from: -399 })).toBe('MÖ 399');
    expect(whenText({ from: -500, to: -400, approx: true })).toBe('yaklaşık MÖ 500–400');
    expect(whenText({ from: 1508, to: 1512 })).toBe('1508–1512');
  });

  it('örtüşen aralıklarda boşluk yoktur', () => {
    expect(gapYears({ from: 1760, to: 1840 }, { from: 1789 })).toBe(0);
    expect(gapYears({ from: 1789 }, { from: 1804 })).toBe(15);
  });

  it('aynı yıllarda başka alanları öne alır, uzak yılları almaz', () => {
    const c = dated('tarih-0001', 1789);
    const all = [c, dated('tarih-0002', 1790), dated('felsefe-0001', 1785), dated('bilim-0001', 1953)].map((x) => ({
      card: x,
    }));
    expect(contemporaries(c, all).map((s) => s.card.id)).toEqual(['felsefe-0001', 'tarih-0002']);
  });
});

describe('oyunlar', () => {
  const image = {
    src: 'https://x/a.jpg',
    page: 'https://x',
    alt: 'görsel açıklaması',
    credit: 'x',
    show: 'cevap' as const,
  };
  const cards = Array.from({ length: 40 }, (_, i) =>
    dated(`tarih-${String(i + 1).padStart(4, '0')}`, 1000 + i * 20, {
      image,
      where: { name: `Yer ${i}`, lat: (i % 9) * 15 - 60, lon: i * 8 - 160 },
      level: (i % 3) + 1,
    }),
  );

  it('önce öğrenilen kartları kullanır, yetmezse kolaylarla tamamlar', () => {
    const d = derive(cards, [review('tarih-0003', '2026-10-01T10:00:00Z', 3, { phase: 'ontest' })]);
    const pool = gamePool(d.states, () => true, 8, mulberry32(1));
    expect(pool[0].card.id).toBe('tarih-0003');
    expect(pool).toHaveLength(8);
    expect(pool.slice(1).every((s) => s.card.level === 1)).toBe(true);
  });

  it('yakın planda doğru cevap seçeneklerdedir ve yinelenmez', () => {
    for (const r of closeUpRounds(derive(cards, []).states, mulberry32(5))) {
      expect(r.options).toHaveLength(4);
      expect(r.options.filter((o) => o.id === r.card.id)).toHaveLength(1);
      expect(new Set(r.options.map((o) => o.id)).size).toBe(4);
    }
    expect(closeUpScore(0, true)).toBe(100);
    expect(closeUpScore(60_000, true)).toBe(20);
    expect(closeUpScore(0, false)).toBe(0);
  });

  it('zaman çizgisinde yerleştirmeyi doğru denetler', () => {
    const [a, b, c] = [dated('tarih-0001', 1000), dated('tarih-0002', 1500), dated('tarih-0003', 1200)];
    expect(fitsTimeline([a, b], c, 1)).toBe(true);
    expect(fitsTimeline([a, b], c, 0)).toBe(false);
    expect(fitsTimeline([a, b], c, 2)).toBe(false);
    expect(correctSlot([a, b], c)).toBe(1);
    const deck = timelineDeck(derive(cards, []).states, mulberry32(2));
    expect(deck).toHaveLength(10);
    expect(new Set(deck.map((x) => x.when!.from)).size).toBe(10);
  });

  it('uzaklığı ve puanı hesaplar', () => {
    expect(distanceKm(41.01, 28.97, 39.93, 32.86)).toBeGreaterThan(330);
    expect(distanceKm(41.01, 28.97, 39.93, 32.86)).toBeLessThan(370);
    expect(whereScore(50)).toBe(100);
    expect(whereScore(2000)).toBeLessThan(40);
    expect(whereRounds(derive(cards, []).states, mulberry32(4))).toHaveLength(5);
  });

  it('oyun sonucu tekrarları etkilemez', () => {
    const d = derive(cards, [ev('oyun', '2026-10-01T10:00:00Z', { game: 'zaman', score: 7, max: 9 })]);
    expect(d.games).toEqual([{ game: 'zaman', score: 7, max: 9, ts: '2026-10-01T10:00:00Z' }]);
    expect(d.reviews).toHaveLength(0);
  });
});

describe('künye alanları', () => {
  it('isteğe bağlıdır; ters aralık reddedilir', () => {
    expect(CardSchema.safeParse(card('tarih-0001')).success).toBe(true);
    expect(CardSchema.safeParse(card('tarih-0001', { when: { from: 1500, to: 1400 } })).success).toBe(false);
    expect(CardSchema.safeParse(card('tarih-0001', { where: { name: 'Yok', lat: 120, lon: 0 } })).success).toBe(false);
  });
});

describe('telefonu bağlama', () => {
  it('karekod yalnızca doğru kodla açılır ve token açıkta durmaz', async () => {
    const payload = { repo: 'ben/veri', token: 'deneme-belirteci', branch: 'main' };
    const code = makeCode();
    expect(code).toMatch(new RegExp(`^[2-9A-HJKMNP-Z]{${CODE_LENGTH}}$`));
    const text = await seal(payload, code);
    expect(text).not.toContain('deneme');
    expect(await unseal(text, showCode(code).toLowerCase())).toEqual(payload);
    await expect(unseal(text, 'YANLISKD')).rejects.toThrow(/Kod uymadı/);
    await expect(unseal('https://ornek.com', code)).rejects.toThrow(/Merak/);
    expect(cleanCode(' ab-2 ')).toBe('AB2');
  });
});

describe('hatırlatıcı', () => {
  const now = new Date(2026, 11, 23, 21, 0);
  it('saat geçtiyse yarından başlar', () => {
    expect(firstAt('20:30', now).getDate()).toBe(24);
    expect(firstAt('22:15', now).getDate()).toBe(23);
  });
  it('her gün yinelenen, bildirimli bir etkinlik üretir', () => {
    const ics = reminderIcs('20:30', 'https://ornek.github.io/merak/', now);
    expect(ics).toContain('DTSTART:20261224T203000\r\n');
    expect(ics).toContain('RRULE:FREQ=DAILY');
    expect(ics).toContain('BEGIN:VALARM');
    expect(googleCalendarUrl('20:30', 'https://ornek.github.io/merak/', now)).toContain(
      '20261224T203000%2F20261224T204500',
    );
  });
});
