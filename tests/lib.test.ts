import { describe, expect, it } from 'vitest';
import { derive, futureEvents, introducedToday, cardPhase } from '../src/lib/state';
import {
  buildSession,
  interleave,
  makeScheduler,
  mulberry32,
  pickNewCards,
  isDue,
  preview,
  recallNow,
  replay,
  requeue,
  State,
  TOUR,
} from '../src/lib/srs';
import { answerBook, matchAnswer, normalize } from '../src/lib/match';
import {
  activeDays,
  calibration,
  confidentErrors,
  answerTrail,
  daysAway,
  dayStars,
  modelCheck,
  modelVerdict,
  seenToday,
  steadyRetention,
  streak,
  trueRetention,
  typicalSeconds,
} from '../src/lib/stats';
import { studyDay, studyDayStart } from '../src/lib/dates';
import { EVIDENCE, sourceUrl } from '../src/lib/evidence';
import { dotSize } from '../src/components/Plots';
import { CardSchema, eventFilePath, parseEvents, slugDevice } from '../src/lib/schema';
import { card, ev, review } from './helpers';

describe('FSRS yeniden oynatma', () => {
  it('tekrarı olmayan kart yenidir', () => {
    const d = derive([card('tarih-0001')], []);
    expect(d.states[0].isNew).toBe(true);
    expect(d.states[0].fsrs.state).toBe(State.New);
  });

  it('art arda hatırlamak aralığı büyütür', () => {
    const f = makeScheduler(0.9);
    const days = (rs: Parameters<typeof replay>[1]) => {
      const m = replay(f, rs);
      return studyDay(m.due) - studyDay(m.last!);
    };
    const a = review('x', '2026-10-01T10:00:00Z', 3);
    const b = review('x', '2026-10-04T10:00:00Z', 3);
    const c = review('x', '2026-10-15T10:00:00Z', 3);
    expect(days([a])).toBeGreaterThanOrEqual(1);
    expect(days([a, b])).toBeGreaterThan(days([a]));
    expect(days([a, b, c])).toBeGreaterThan(days([a, b]));
  });

  it('aynı girdiyle her zaman aynı sonucu verir', () => {
    const rs = [review('x', '2026-10-01T10:00:00Z', 3), review('x', '2026-10-03T10:00:00Z', 4)];
    const a = replay(makeScheduler(0.9), rs);
    const b = replay(makeScheduler(0.9), rs);
    expect(a.due.toISOString()).toBe(b.due.toISOString());
  });

  it('"Bilemedim" sonrası kart yeniden öğrenmeye düşer', () => {
    const f = makeScheduler(0.9);
    const c = replay(f, [
      review('x', '2026-10-01T10:00:00Z', 3),
      review('x', '2026-10-01T10:15:00Z', 3),
      review('x', '2026-10-10T10:00:00Z', 1),
    ]);
    expect(c.state).toBe(State.Relearning);
    expect(c.lapses).toBe(1);
  });
});

describe('olaylardan durum', () => {
  it('iki cihazdan gelen olayları id ile birleştirir, sırayı zamana göre kurar', () => {
    const a = review('tarih-0001', '2026-10-01T10:00:00Z', 3, { device: 'telefon' });
    const b = review('tarih-0001', '2026-10-02T10:00:00Z', 3, { device: 'laptop' });
    const d = derive([card('tarih-0001')], [b, a, a]);
    expect(d.reviews.map((r) => r.id)).toEqual([a.id, b.id]);
    expect(d.states[0].reviews).toHaveLength(2);
  });

  it('askıya alma, işaret, okuma ve ayar olaylarını uygular', () => {
    const cards = [
      card('bilim-0001'),
      card('bilim-0002', { source: { readingId: 'r1' } }),
    ];
    const events = [
      ev('askiya-al', '2026-10-01T00:00:00Z', { cardId: 'bilim-0001' }),
      ev('isaret', '2026-10-01T00:01:00Z', { cardId: 'bilim-0002', note: 'tarih yanlış' }),
      ev('okuma', '2026-10-01T00:02:00Z', {
        reading: { id: 'r1', title: 'Kozmos', kind: 'kitap', date: '2026-10-01' },
      }),
      ev('okuma', '2026-10-01T00:03:00Z', {
        reading: { id: 'r2', title: 'Silinecek', kind: 'makale', date: '2026-10-01' },
      }),
      ev('okuma-sil', '2026-10-01T00:04:00Z', { readingId: 'r2' }),
      ev('ayar', '2026-10-01T00:05:00Z', { key: 'retention', value: 0.99 }),
      ev('ayar', '2026-10-01T00:06:00Z', { key: 'newPerDay', value: 15 }),
    ];
    const d = derive(cards, events);
    expect(d.byId.get('bilim-0001')!.suspended).toBe(true);
    expect(d.byId.get('bilim-0002')!.flag).toBe('tarih yanlış');
    expect(d.readings.map((r) => r.id)).toEqual(['r1']);
    expect(d.readings[0].cardIds).toEqual(['bilim-0002']);
    expect(d.settings.retention).toBe(0.97); // üst sınıra kırpılır
    expect(d.settings.newPerDay).toBe(15);
  });

  it('alan merakını ön test puanlarının ortalamasından hesaplar', () => {
    const d = derive(
      [card('sanat-0001'), card('sanat-0002'), card('tarih-0001')],
      [
        review('sanat-0001', '2026-10-01T10:00:00Z', 3, { phase: 'ontest', curiosity: 3 }),
        review('sanat-0002', '2026-10-01T10:01:00Z', 3, { phase: 'ontest', curiosity: 2 }),
        review('tarih-0001', '2026-10-01T10:02:00Z', 3, { phase: 'ontest', curiosity: 1 }),
      ],
    );
    expect(d.domainCuriosity.sanat).toBe(2.5);
    expect(d.domainCuriosity.tarih).toBe(1);
  });

  it('bugün tanıtılan yeni kartları sayar', () => {
    const now = new Date();
    const rs = [
      review('a', now.toISOString(), 3, { phase: 'ontest' }),
      review('a', now.toISOString(), 3, { phase: 'tekrar' }),
      review('b', '2020-01-01T00:00:00Z', 3, { phase: 'ontest' }),
    ];
    expect(introducedToday(rs, now)).toBe(1);
  });
});

describe('oturum', () => {
  const domains = ['tarih', 'bilim', 'sanat', 'felsefe'];
  const cards = domains.flatMap((d) => [1, 2, 3, 4, 5].map((i) => card(`${d}-000${i}`)));

  it('karma çalışma: mümkünse aynı alandan iki kart art arda gelmez', () => {
    const items = ['a', 'a', 'a', 'b', 'b', 'c', 'c', 'a'];
    const out = interleave(items, (x) => x);
    for (let i = 1; i < out.length; i++) expect(out[i]).not.toBe(out[i - 1]);
  });

  it('vadesi gelenleri ve yeni kart hakkını birleştirir', () => {
    const now = new Date('2026-10-20T12:00:00Z');
    const events = [
      review('tarih-0001', '2026-10-01T10:00:00Z', 3, { phase: 'ontest' }),
      review('bilim-0001', '2026-10-01T10:00:00Z', 3, { phase: 'ontest' }),
    ];
    const d = derive(cards, events);
    const q = buildSession(d.states, {
      now,
      scheduler: d.scheduler,
      newRemaining: 4,
      domainCuriosity: {},
      rng: mulberry32(1),
    });
    expect(q.filter((x) => !x.isNew).map((x) => x.cardId).sort()).toEqual(['bilim-0001', 'tarih-0001']);
    expect(q.filter((x) => x.isNew)).toHaveLength(4);
    for (let i = 1; i < q.length; i++) expect(q[i].domain).not.toBe(q[i - 1].domain);
  });

  it('askıdaki kartları oturuma almaz', () => {
    const d = derive([card('tarih-0001')], [ev('askiya-al', '2026-10-01T00:00:00Z', { cardId: 'tarih-0001' })]);
    expect(buildSession(d.states, { now: new Date(), scheduler: d.scheduler, newRemaining: 5, domainCuriosity: {}, rng: mulberry32(1) })).toEqual([]);
  });

  it('okumadan çıkan kartlar yeni kart seçiminde önce gelir', () => {
    const withReading = [...cards, card('ekonomi-0001', { source: { readingId: 'r1' }, createdAt: '2026-10-15T00:00:00Z' })];
    const d = derive(withReading, []);
    const picked = pickNewCards(d.states.filter((s) => s.isNew), 3, {}, mulberry32(7));
    expect(picked[0].card.id).toBe('ekonomi-0001');
  });

  it('merakı yüksek alan daha sık seçilir ama diğer alanlar da gelir', () => {
    const many = domains.flatMap((d) => Array.from({ length: 300 }, (_, i) => card(`${d}-${String(i + 1).padStart(4, '0')}`)));
    const d = derive(many, []);
    const picked = pickNewCards(d.states, 400, { sanat: 3, tarih: 1, bilim: 1, felsefe: 1 }, mulberry32(42));
    const count = (dom: string) => picked.filter((s) => s.card.domain === dom).length;
    // Beklenen pay: 0.7 * 9/12 + 0.3 * 1/4 ≈ %60
    expect(count('sanat') / 400).toBeGreaterThan(0.5);
    expect(count('tarih')).toBeGreaterThan(20);
    expect(count('felsefe')).toBeGreaterThan(20);
  });

  describe('verilen söz birikme varken de tutulur', () => {
    const now = new Date(2026, 11, 1, 12);
    const many = Array.from({ length: 60 }, (_, i) => card(`${domains[i % 4]}-${String(i + 1).padStart(4, '0')}`));
    // Hepsi aylar önce öğrenilmiş ve çoktan unutulmaya yüz tutmuş
    const old = many.map((c) => review(c.id, '2026-08-01T10:00:00Z', 3, { phase: 'ontest' }));
    const minutesAgo = (m: number) => new Date(now.getTime() - m * 60_000).toISOString();
    const tour = (events: Parameters<typeof derive>[1], at = now, limit = 10) => {
      const d = derive(many, events);
      return buildSession(d.states, { now: at, scheduler: d.scheduler, newRemaining: 0, domainCuriosity: {}, rng: mulberry32(1), limit }).map((x) => x.cardId);
    };
    const id = many[7].id;

    it('az önce bilinemeyen kart sonraki turdadır, ama turun başında değil', () => {
      const q = tour([...old, review(id, minutesAgo(3), 1)]);
      expect(q).toHaveLength(10);
      expect(q.indexOf(id)).toBeGreaterThanOrEqual(6);
    });

    it('dün bilinemeyip yarım kalan kart bugünkü turdadır', () => {
      expect(tour([...old, review(id, minutesAgo(24 * 60), 1)])).toContain(id);
    });

    it('emin olunup yanılınan kart ertesi gün yoklanır', () => {
      const events = [...old, review(id, minutesAgo(9), 1, { confidence: 3 }), review(id, minutesAgo(4), 3)];
      expect(tour(events)).not.toContain(id);
      expect(tour(events, new Date(2026, 11, 2, 12))).toContain(id);
    });

    it('bilinemeyen kart %100 hatırlanıyor görünmez', () => {
      const d = derive(many, [...old, review(id, minutesAgo(1), 1)]);
      const s = d.byId.get(id)!;
      expect(recallNow(s, d.scheduler, now)).toBeLessThan(0.95);
      expect(isDue(s, now)).toBe(true);
      const fresh = derive(many, [...old, review(id, minutesAgo(1), 3)]);
      expect(recallNow(fresh.byId.get(id)!, fresh.scheduler, now)).toBe(1);
    });
  });

  it('bilinemeyen kart sekiz kart sonra yeniden gelir; ara kalmadıysa sonraki oturuma kalır', () => {
    const q = Array.from({ length: 12 }, (_, i) => i);
    expect(requeue(q, 0, 0).indexOf(0, 1)).toBe(9);
    expect(requeue(q, 8, 8)).toEqual([...q, 8]);
    expect(requeue(q, 10, 10)).toEqual(q);
    expect(requeue(q, 11, 11)).toEqual(q);
  });

  it('yığılan tekrarlar turlara bölünür: önce unutulmaya en yakın olanlar, yeni kart yok', () => {
    const many = Array.from({ length: 50 }, (_, i) => card(`tarih-${String(i + 1).padStart(4, '0')}`));
    const rs = many.slice(0, 40).map((c, i) => review(c.id, '2026-08-01T10:00:00Z', i < 25 ? 2 : 4, { phase: 'ontest' }));
    const now = new Date('2026-12-01T10:00:00Z');
    const d = derive(many, rs);
    const q = buildSession(d.states, { now, scheduler: d.scheduler, newRemaining: 10, domainCuriosity: {}, rng: mulberry32(1) });
    expect(q).toHaveLength(TOUR);
    expect(q.every((x) => !x.isNew)).toBe(true);
    const ids = new Set(q.map((x) => x.cardId));
    expect(many.slice(0, 25).every((c) => ids.has(c.id))).toBe(true);
  });
});

describe('vade, geri alma ve zorluk', () => {
  // Yerel saatle kurulur: gün sınırı kullanıcının saatine göredir
  const at = (day: number, h: number, m = 0) => new Date(2026, 9, day, h, m);

  it('gün saat 04.00’te başlar: gece yarısından sonra çalışmak hâlâ aynı gündür', () => {
    expect(studyDay(at(2, 3, 43))).toBe(studyDay(at(1, 22)));
    expect(studyDay(at(2, 4))).toBe(studyDay(at(1, 22)) + 1);
    expect(studyDayStart(studyDay(at(2, 12)))).toEqual(at(2, 4));
  });

  it('hatırlanan kart en erken ertesi gün gelir ve o günün başından beri bekler', () => {
    const d = derive([card('tarih-0001')], [review('tarih-0001', at(1, 23).toISOString(), 2, { phase: 'ontest' })]);
    const due = d.states[0].fsrs.due;
    expect(due.getHours()).toBe(4);
    expect(studyDay(due)).toBeGreaterThan(studyDay(at(1, 23)));
    expect(isDue(d.states[0], new Date(due.getTime() + 60_000))).toBe(true);
    expect(isDue(d.states[0], new Date(due.getTime() - 60_000))).toBe(false);
  });

  it('bilinemeyen kart hatırlanana kadar bekler, hatırlanınca yarına kalır', () => {
    const miss = review('tarih-0001', at(1, 10).toISOString(), 1, { phase: 'ontest' });
    const open = derive([card('tarih-0001')], [miss]);
    expect(isDue(open.states[0], at(1, 10, 1))).toBe(true);
    const closed = derive([card('tarih-0001')], [miss, review('tarih-0001', at(1, 10, 6).toISOString(), 3)]);
    expect(isDue(closed.states[0], at(1, 23))).toBe(false);
    expect(isDue(closed.states[0], at(2, 9))).toBe(true);
  });

  it('emin olunup yanılınan olgun kart, aynı gün hatırlansa da ertesi gün yoklanır', () => {
    const past = [1, 4, 14].map((d, i) => review('tarih-0001', at(d, 10).toISOString(), 4, i ? {} : { phase: 'ontest' }));
    const later = new Date(2026, 11, 20, 10);
    const run = (confidence: 1 | 3) => {
      const again = new Date(later.getTime() + 360_000);
      const d = derive(
        [card('tarih-0001')],
        [
          ...past,
          review('tarih-0001', later.toISOString(), 1, { confidence }),
          review('tarih-0001', again.toISOString(), 4, { confidence: 3 }),
        ],
      );
      return studyDay(d.states[0].fsrs.due) - studyDay(later);
    };
    expect(run(3)).toBe(1);
    expect(run(1)).toBeGreaterThan(1);
  });

  it('düğmede yazan süre gerçekleşir; zor ≤ normal ≤ kolay', () => {
    const histories = [
      [],
      [review('tarih-0001', at(1, 10).toISOString(), 3, { phase: 'ontest' })],
      [review('tarih-0001', at(1, 10).toISOString(), 1, { phase: 'ontest' }), review('tarih-0001', at(1, 11).toISOString(), 3)],
      [review('tarih-0001', at(1, 10).toISOString(), 3, { phase: 'ontest' }), review('tarih-0001', at(3, 10).toISOString(), 3)],
    ];
    for (const rs of histories) {
      for (const now of [at(4, 9), at(25, 9), new Date(2026, 11, 23, 2)]) {
        const d = derive([card('tarih-0001')], rs);
        const p = preview(d.scheduler, d.states[0], now);
        expect(p[1].days).toBe(0);
        expect(p[2].days).toBeGreaterThanOrEqual(1);
        expect(p[3].days).toBeGreaterThanOrEqual(p[2].days);
        expect(p[4].days).toBeGreaterThanOrEqual(p[3].days);
        for (const g of [2, 3, 4] as const) {
          const after = derive([card('tarih-0001')], [...rs, review('tarih-0001', now.toISOString(), g)]);
          expect(studyDay(after.states[0].fsrs.due) - studyDay(now)).toBe(p[g].days);
        }
      }
    }
  });

  it('süre, hatırlama olasılığının hedefe ineceği güne denk gelir', () => {
    for (const target of [0.85, 0.9, 0.95]) {
      const f = makeScheduler(target);
      const m = replay(f, [1, 5, 20].map((d) => review('x', at(d, 10).toISOString(), 3)));
      const days = studyDay(m.due) - studyDay(m.last!);
      // Kartlar birlikte dönmesin diye eklenen küçük oynama kadar pay
      expect(Math.abs(f.forgetting_curve(days, m.stability) - target)).toBeLessThan(0.015);
    }
  });

  it('iptal edilen not hiç verilmemiş sayılır', () => {
    const wrong = review('tarih-0001', '2026-10-01T10:00:00Z', 1, { phase: 'ontest' });
    const d = derive([card('tarih-0001')], [wrong, ev('tekrar-iptal', '2026-10-01T10:00:05Z', { eventId: wrong.id })]);
    expect(d.states[0].isNew).toBe(true);
    expect(d.reviews).toHaveLength(0);
  });

  it('hatırlama olasılığı zamanla düşer', () => {
    const d = derive([card('tarih-0001')], [review('tarih-0001', '2026-10-01T10:00:00Z', 4, { phase: 'ontest' })]);
    const at1 = recallNow(d.states[0], d.scheduler, new Date('2026-10-02T10:00:00Z'));
    const at60 = recallNow(d.states[0], d.scheduler, new Date('2026-12-01T10:00:00Z'));
    expect(at1).toBeGreaterThan(at60);
    expect(at60).toBeGreaterThan(0);
  });

  it('tek bir düşük merak puanı alanı geri plana atmaz', () => {
    const one = (id: string, curiosity: 1 | 3) => review(id, '2026-10-01T10:00:00Z', 3, { phase: 'ontest', curiosity });
    const d = derive([card('tarih-0001'), card('sanat-0001')], [one('tarih-0001', 1), one('sanat-0001', 3)]);
    expect(d.domainCuriosity.tarih).toBe(1);
    const ratio = (d.domainInterest.sanat! / d.domainInterest.tarih!) ** 2;
    expect(ratio).toBeGreaterThan(1);
    expect(ratio).toBeLessThan(2);
  });

  it('kolay kartları zaten bilen kullanıcıya daha zor kartlar seçer', () => {
    const cards = Array.from({ length: 90 }, (_, i) =>
      card(`tarih-${String(i + 1).padStart(4, '0')}`, { level: ((i % 3) + 1) as 1 | 2 | 3 }),
    );
    const known = cards.filter((c) => c.level === 1).slice(0, 12).map((c) => review(c.id, '2026-10-01T10:00:00Z', 3, { phase: 'ontest' }));
    const d = derive(cards, known);
    expect(d.knownByLevel[1]).toBeGreaterThan(0.85);
    const picked = pickNewCards(d.states.filter((s) => s.isNew), 30, {}, mulberry32(3), d.knownByLevel);
    const n = (l: number) => picked.filter((s) => s.card.level === l).length;
    expect(n(2)).toBeGreaterThan(n(1));
    expect(n(2) + n(3)).toBeGreaterThan(20);
  });
});

describe('gelecek tarihli kayıtlar', () => {
  it('saati ileri cihazın kaydı ayrılır, saat dilimi farkı ayrılmaz', () => {
    const now = Date.parse('2026-12-24T20:00:00Z');
    const events = [review('a', '2026-12-24T19:00:00.000Z', 3), review('a', '2026-12-25T09:00:00.000Z', 3), review('a', '2030-01-01T09:00:00.000Z', 3)];
    expect(futureEvents(events, now).map((e) => e.ts.slice(0, 4))).toEqual(['2030']);
  });
});

describe('cevap eşleştirme', () => {
  it('Türkçe büyük/küçük harf ve aksanları katlar', () => {
    expect(normalize('İSTANBUL')).toBe('istanbul');
    expect(normalize('Işık')).toBe('isik');
    expect(normalize('  Çağdaş  Şiir! ')).toBe('cagdas siir');
  });

  it('tam, yakın, farklı ve boş sonuçlarını verir', () => {
    expect(matchAnswer('istanbul', 'İstanbul')).toBe('tam');
    expect(matchAnswer('Mustafa Kemal', 'Mustafa Kemal (Atatürk)')).toBe('tam');
    expect(matchAnswer('Dostoyevski', 'Dostoyevskiy')).toBe('yakin');
    expect(matchAnswer('sanırım 1453 yılında', '1453')).toBe('yakin');
    expect(matchAnswer('1071', '1453')).toBe('farkli');
    expect(matchAnswer('Paris', 'Londra')).toBe('farkli');
    expect(matchAnswer('   ', 'Londra')).toBe('bos');
    expect(matchAnswer('ottoman', 'Osmanlı', ['Ottoman'])).toBe('tam');
  });

  it('kısa cevaplarda yazım hatasını kabul etmez', () => {
    expect(matchAnswer('1454', '1453')).toBe('farkli');
  });

  it('sayı, Roma rakamı ve sıra sözcüğündeki farkı yakın saymaz', () => {
    expect(matchAnswer('29 Mayıs 1435', '29 Mayıs 1453')).toBe('farkli');
    expect(matchAnswer('MÖ 45', 'MÖ 44')).toBe('farkli');
    expect(matchAnswer('29 Mart 1453', '29 Mayıs 1453', ['1453'])).toBe('farkli');
    expect(matchAnswer('1914–1919', '1914–1918')).toBe('farkli');
    expect(matchAnswer('III. Mehmed', 'II. Mehmed')).toBe('farkli');
    expect(matchAnswer('II. Dünya Savaşı', 'I. Dünya Savaşı')).toBe('farkli');
    expect(matchAnswer('Birinci Dünya Savaşı', 'İkinci Dünya Savaşı')).toBe('farkli');
    expect(matchAnswer('Dünya Savaşı', 'İkinci Dünya Savaşı')).toBe('farkli');
    // Sayı doğruysa harf hatası yine kabul edilir
    expect(matchAnswer('29 Mayis 1453', '29 Mayıs 1453')).toBe('tam');
    expect(matchAnswer('29 Mayss 1453', '29 Mayıs 1453')).toBe('yakin');
    expect(matchAnswer('II. Mehmet', 'II. Mehmed')).toBe('yakin');
    expect(matchAnswer('İkinci Dünya Savasi', 'İkinci Dünya Savaşı')).toBe('tam');
    expect(matchAnswer('Ikinci Dunya Savsi', 'İkinci Dünya Savaşı')).toBe('yakin');
  });

  it('birbirine benzeyen ama başka anlama gelen cevapları ayırır', () => {
    expect(matchAnswer('Dolaysız vergi', 'Dolaylı vergi', ['dolaylı'])).toBe('farkli');
    expect(matchAnswer('bağlantılı ülkeler', 'Bağlantısız ülkeler')).toBe('farkli');
    expect(matchAnswer('Lozan Antlaşması', 'Roma', ['Roma Antlaşması'])).toBe('farkli');
    expect(matchAnswer('Roma Antlaşması', 'Lozan Antlaşması')).toBe('farkli');
    expect(matchAnswer('on beş', '5', ['beş'])).toBe('farkli');
    expect(matchAnswer('sekiz milyar', '8', ['sekiz'])).toBe('farkli');
    expect(matchAnswer('dört', '14', ['on dört'])).toBe('farkli');
    expect(matchAnswer('MS 44', 'MÖ 44')).toBe('farkli');
    expect(matchAnswer('simetrik şifreleme', 'Asimetrik şifreleme')).toBe('farkli');
    expect(matchAnswer('0 Rh+', '0 Rh negatif', ['0 negatif'])).toBe('farkli');
    expect(matchAnswer('0+', '0 Rh negatif', ['0 negatif'])).toBe('farkli');
    expect(matchAnswer('A negatif', '0 Rh negatif', ['0 negatif', 'O negatif'])).toBe('farkli');
    expect(matchAnswer('8 saat', '8 dakika', ['8'])).toBe('farkli');
    expect(matchAnswer('8 dakika 20 saniye', '8 dakika', ['8'])).toBe('yakin');
    expect(matchAnswer('Wrigth kardeşler', 'Wright kardeşler')).toBe('yakin');
    expect(matchAnswer('0 Rh-', '0 Rh negatif')).toBe('tam');
    expect(matchAnswer('0 Rh−', '0 Rh negatif')).toBe('tam');
    expect(matchAnswer('46 kromozom', '46')).toBe('yakin');
    expect(matchAnswer('yaklaşık 14', '14')).toBe('yakin');
    expect(matchAnswer('29 Mayıs 1453', '1453')).toBe('yakin');
    expect(matchAnswer('yurtiçi hasıla', 'Yurt içi hasıla')).toBe('yakin');
    // Yazım hatası, ek ve yazım farkı yakın kalır
    expect(matchAnswer('M.Ö. 44', 'MÖ 44')).toBe('tam');
    expect(matchAnswer('Sümerliler', 'Sümerler')).toBe('yakin');
    expect(matchAnswer('Leonardo de Vinci', 'Leonardo da Vinci')).toBe('yakin');
    expect(matchAnswer('Göbekli Tepe', 'Göbeklitepe')).toBe('yakin');
    expect(matchAnswer('beş ülke', '5', ['beş'])).toBe('yakin');
    expect(matchAnswer('Dolaylı vergı', 'Dolaylı vergi')).toBe('tam');
    expect(matchAnswer('Yüzyıl Savaşları', 'Yüz Yıl Savaşları')).toBe('yakin');
    expect(matchAnswer('Yüz Yıl Savaşları', 'Yüzyıl Savaşları')).toBe('yakin');
    expect(matchAnswer('Teizm', 'Ateizm')).toBe('farkli');
    expect(matchAnswer('hipotansiyon', 'Hipertansiyon')).toBe('farkli');
    expect(matchAnswer('Empresyonizm', 'Ekspresyonizm')).toBe('farkli');
    expect(matchAnswer('mikroekonomi', 'Makroekonomi')).toBe('farkli');
  });

  it('kesmesiz yazılan eki tanır, ad türeten eki ve benzer kelimeyi ek saymaz', () => {
    const near: Array<[string, string]> = [
      ['romada', 'Roma'],
      ['romadadır', 'Roma'],
      ['ingilterede', 'İngiltere'],
      ['Işık hızıdır', 'Işık hızı'],
      ['istanbul boğazında', 'İstanbul Boğazı'],
      ['1453te', '1453'],
      ['romanın başkenti', 'Roma'],
    ];
    for (const [typed, answer] of near) expect([typed, matchAnswer(typed, answer)]).toEqual([typed, 'yakin']);
    const far: Array<[string, string, string[]?]> = [
      ['Romalı', 'Roma'],
      ['Romanya', 'Roma'],
      ['Nijerya', 'Nijer'],
      ['Almanya', 'Alman'],
      ['Adana', 'Ada'],
      ['altına', '6', ['altı']],
      ['beste', '5', ['beş']],
      ['dolaylıdır', 'Dolaysız'],
    ];
    for (const [typed, answer, accept] of far) expect([typed, matchAnswer(typed, answer, accept)]).toEqual([typed, 'farkli']);
    // Ek almış olsa da destedeki başka bir cevap doğru sayılmaz
    expect(matchAnswer('Kanuni', 'Kanun', [], answerBook([{ answer: 'Kanuni' }]))).toBe('farkli');
  });

  it('kısa adda tek ünsüz başka bir addır; kayan parmak ve benzer ses yazım hatasıdır', () => {
    for (const [typed, answer] of [
      ['Likyalılar', 'Lidyalılar'],
      ['Likya', 'Lidya'],
      ['İzlanda', 'İrlanda'],
      ['Malta', 'Yalta'],
      ['Gambiya', 'Zambiya'],
    ]) {
      expect([typed, matchAnswer(typed, answer)]).toEqual([typed, 'farkli']);
    }
    for (const [typed, answer] of [
      ['Pikasso', 'Picasso'],
      ['Orvell', 'Orwell'],
      ['Kamus', 'Camus'],
      ['Moskava', 'Moskova'],
      ['Lidta', 'Lidya'],
      ['Lidyaa', 'Lidya'],
      ['Liday', 'Lidya'],
    ]) {
      expect([typed, matchAnswer(typed, answer)]).toEqual([typed, 'yakin']);
    }
  });

  it('kan grubunun işareti ayrı ya da ayraçla yazılabilir; “46 çift” 46 değildir', () => {
    for (const typed of ['0 Rh (-)', '0 Rh(−)', '0 Rh −', '0 Rh -']) expect(matchAnswer(typed, '0 Rh negatif')).toBe('tam');
    expect(matchAnswer('0 (-)', '0 Rh negatif', ['0 negatif'])).toBe('tam');
    for (const typed of ['0 Rh (+)', '0 Rh +', 'A Rh (-)', 'AB (-)']) {
      expect(matchAnswer(typed, '0 Rh negatif', ['0 negatif'])).toBe('farkli');
    }
    expect(matchAnswer('46 çift', '46', ['23 çift'])).toBe('farkli');
    expect(matchAnswer('23 çift kromozom', '46', ['23 çift'])).toBe('yakin');
  });

  it('ondalık virgülü yutmaz, binlik ayırıcıyı yazım sayar', () => {
    expect(matchAnswer('138 milyar yıl', '13,8 milyar yıl')).toBe('farkli');
    expect(matchAnswer('15', '1,5')).toBe('farkli');
    expect(matchAnswer('3,14', '314')).toBe('farkli');
    expect(matchAnswer('13.8 milyar yıl', '13,8 milyar yıl')).toBe('tam');
    expect(matchAnswer('13,8 milyar', '13,8 milyar yıl')).toBe('yakin');
    for (const typed of ['3000', '3.000', '3 000', '3,000']) expect(matchAnswer(typed, '3.000')).toBe('tam');
    expect(matchAnswer('300000 km/s', 'yaklaşık 300.000 km/s')).toBe('yakin');
    expect(matchAnswer('19 14', '1914')).toBe('farkli');
    expect(matchAnswer('29.05.1453', '29 Mayıs 1453')).toBe('tam');
    expect(matchAnswer('29/5/1453', '29 Mayıs 1453')).toBe('tam');
    expect(matchAnswer('29.03.1453', '29 Mayıs 1453', ['1453'])).toBe('farkli');
  });

  it('çağın her yazımını tanır, yanlış çağı ayırır, yazılmamış çağı yanlış saymaz', () => {
    for (const typed of ['İÖ 399', 'İ.Ö. 399', 'M.Ö.399', 'milattan önce 399', 'İsa’dan önce 399']) {
      expect(matchAnswer(typed, 'MÖ 399')).toBe('tam');
    }
    expect(matchAnswer('399 MÖ', 'MÖ 399')).toBe('yakin');
    expect(matchAnswer('399', 'MÖ 399')).toBe('yakin');
    expect(matchAnswer('MS 399', 'MÖ 399')).toBe('farkli');
    expect(matchAnswer('MÖ 79', 'MS 79', ['79'])).toBe('farkli');
    expect(matchAnswer('MÖ 1453', '1453')).toBe('farkli');
    expect(matchAnswer('79', 'MS 79')).toBe('yakin');
  });

  it('destedeki başka bir cevabı yazım hatası saymaz', () => {
    const book = answerBook([
      { answer: 'Claude Monet', accept: ['Monet'] },
      { answer: 'Édouard Manet', accept: ['Manet'] },
      { answer: 'Van Gölü', accept: ['Van'] },
      { answer: 'Vincent van Gogh', accept: ['van Gogh'] },
      { answer: 'Hangisi', options: ['Deizm', 'Teizm'] },
    ]);
    const monet = (typed: string) => matchAnswer(typed, 'Claude Monet', ['Monet'], book);
    expect(monet('Manet')).toBe('farkli');
    expect(monet('Claude Manet')).toBe('farkli');
    expect(monet('Monett')).toBe('yakin');
    expect(monet('monet')).toBe('tam');
    expect(matchAnswer('van gogh', 'Van Gölü', ['Van'], book)).toBe('farkli');
    expect(matchAnswer('van gölü sanırım', 'Van Gölü', ['Van'], book)).toBe('yakin');
    expect(matchAnswer('Teizm', 'Deizm', [], book)).toBe('farkli');
  });
});

describe('istatistik', () => {
  it('gerçek hatırlama oranı yalnızca günün ilk hatırlama denemesini sayar', () => {
    const rs = [
      review('a', '2026-10-10T09:00:00Z', 1),
      review('a', '2026-10-10T09:05:00Z', 3), // aynı gün ikinci deneme: sayılmaz
      review('b', '2026-10-10T09:00:00Z', 3),
      review('c', '2026-10-10T09:00:00Z', 3, { phase: 'ontest' }), // ön test: sayılmaz
    ];
    const r = trueRetention(rs, new Date('2026-10-01T00:00:00Z'));
    expect(r.n).toBe(2);
    expect(r.rate).toBe(0.5);
  });

  it('kart o gün ilk kez görüldüyse birkaç dakika sonraki tekrar hatırlama sayılmaz', () => {
    const rs = [
      review('a', '2026-10-10T09:00:00Z', 1, { phase: 'ontest' }),
      review('a', '2026-10-10T09:05:00Z', 3), // cevabı az önce okudu
      review('a', '2026-10-12T09:00:00Z', 1),
    ];
    expect(trueRetention(rs, new Date('2026-10-01T00:00:00Z'))).toMatchObject({ n: 1, success: 0 });
  });

  it('süre tahmini kullanıcının kendi hızından gelir', () => {
    expect(typicalSeconds([])).toEqual({ yeni: 60, tekrar: 25 });
    const rs = [30, 35, 40, 45, 900].map((s, i) => review(`k${i}`, '2026-10-10T09:00:00Z', 3, { ms: s * 1000 }));
    expect(typicalSeconds(rs).tekrar).toBe(40);
  });

  it('kalibrasyon güven düzeyine göre doğruluğu hesaplar', () => {
    const rs = [
      review('a', '2026-10-10T09:00:00Z', 3, { confidence: 3 }),
      review('b', '2026-10-10T09:00:00Z', 1, { confidence: 3 }),
      review('c', '2026-10-10T09:00:00Z', 1, { confidence: 1 }),
    ];
    const cal = calibration(rs);
    expect(cal[2]).toMatchObject({ confidence: 3, n: 2, rate: 0.5 });
    expect(cal[0]).toMatchObject({ confidence: 1, n: 1, rate: 0 });
    expect(cal[1].rate).toBeNull();
  });

  it('kalibrasyon aynı gün yapılan ikinci denemeyi saymaz', () => {
    const rs = [
      review('a', '2026-10-10T09:00:00Z', 1, { confidence: 3 }),
      review('a', '2026-10-10T09:06:00Z', 3, { confidence: 3 }),
    ];
    expect(calibration(rs)[2]).toMatchObject({ n: 1, rate: 0 });
  });

  it('beklenen ve gerçek hatırlamayı yalnızca başka günlerdeki denemelerden hesaplar', () => {
    const d = derive(
      [card('tarih-0001')],
      [
        review('tarih-0001', '2026-10-10T09:00:00Z', 3, { phase: 'ontest' }),
        review('tarih-0001', '2026-10-10T09:06:00Z', 3),
        review('tarih-0001', '2026-10-20T09:00:00Z', 1),
        review('tarih-0001', '2026-10-20T09:06:00Z', 3),
      ],
    );
    const m = modelCheck(d.states, d.scheduler)!;
    expect(m).toMatchObject({ n: 1, actual: 0 });
    expect(m.expected).toBeGreaterThan(0.6);
    expect(m.expected).toBeLessThan(1);
  });

  it('hesap için uyarıyı yalnızca rastlantıyla açıklanamayan farkta verir', () => {
    const m = (n: number, expected: number, actual: number) => ({
      n,
      expected,
      actual,
      noise: (1.96 * Math.sqrt(expected * (1 - expected) * n)) / n,
    });
    expect(modelVerdict(m(49, 0.9, 0.5))).toBe('az');
    // 50 denemede 6 puan, kusursuz bir hesapta da sık görülür; 400 denemede görülmez
    expect(modelVerdict(m(50, 0.9, 0.84))).toBe('uygun');
    expect(modelVerdict(m(400, 0.9, 0.84))).toBe('kotu');
    expect(modelVerdict(m(400, 0.85, 0.92))).toBe('iyi');
    // Çok denemede ölçülebilen ama önemsiz fark ayar değiştirtmez
    expect(modelVerdict(m(5000, 0.9, 0.88))).toBe('uygun');
  });

  it('emin olunan hataları kart başına bir kez listeler', () => {
    const rs = [
      review('a', '2026-10-10T09:00:00Z', 1, { confidence: 3 }),
      review('a', '2026-10-11T09:00:00Z', 1, { confidence: 3 }),
      review('b', '2026-10-11T09:00:00Z', 1, { confidence: 2 }),
    ];
    expect(confidentErrors(rs).map((r) => r.cardId)).toEqual(['a']);
  });

  it('seri bugün çalışılmadıysa dünden geriye sayar', () => {
    const now = new Date(2026, 9, 20, 12);
    const at = (day: number) => new Date(2026, 9, day, 10).toISOString();
    expect(streak([review('a', at(17), 3), review('a', at(18), 3), review('a', at(19), 3)], now)).toBe(3);
    expect(streak([review('a', at(17), 3)], now)).toBe(0);
    // Tek boş gün seriyi bozmaz, iki boş gün bozar
    expect(streak([review('a', at(16), 3), review('a', at(17), 3), review('a', at(19), 3)], now)).toBe(3);
    expect(streak([review('a', at(16), 3), review('a', at(19), 3)], now)).toBe(1);
    expect(activeDays([review('a', at(16), 3), review('a', at(16), 3), review('a', at(19), 3)], now)).toBe(2);
  });

  it('uzun aradan dönülen gün boyunca ara aynı kalır; bugün görülen kartlar bir kez sayılır', () => {
    const at = (day: number, h: number) => new Date(2026, 9, day, h).toISOString();
    const old = [review('a', at(1, 10), 3), review('b', at(1, 11), 3)];
    const now = new Date(2026, 9, 21, 12);
    expect(daysAway(old, now)).toBe(20);
    // Turun ortasında da 20: ilk cevapla sıfırlansa ana düğme kısa turdan uzuna atlardı
    const back = [...old, review('a', at(21, 9), 1), review('a', at(21, 10), 3), review('b', at(21, 11), 3)];
    expect(daysAway(back, now)).toBe(20);
    expect(seenToday(back, now)).toBe(2);
    // Gece yarısından sonra hâlâ aynı çalışma günü, sabah yeni gün
    expect(daysAway(back, new Date(2026, 9, 22, 2))).toBe(20);
    expect(daysAway(back, new Date(2026, 9, 22, 9))).toBe(1);
    expect(seenToday(back, new Date(2026, 9, 22, 9))).toBe(0);
    // Hiç geçmişi olmayan ya da ilk günündeki kişi ara vermiş sayılmaz
    expect(daysAway([], now)).toBe(0);
    expect(daysAway([review('a', at(21, 9), 3)], now)).toBe(0);
  });

  it('tek cümlelik oran, son ayda az deneme varsa bütün geçmişten gelir', () => {
    const now = new Date(2026, 9, 28, 12);
    const at = (daysAgo: number, h = 10) => new Date(2026, 9, 28 - daysAgo, h).toISOString();
    // İlk görüş sayılmasın diye her kartın önce bir ön testi var; geçen yıl 40 denemede 36 doğru
    const first = Array.from({ length: 40 }, (_, i) => review(`k${i}`, at(300), 3, { phase: 'ontest' }));
    const year = Array.from({ length: 40 }, (_, i) => review(`k${i}`, at(200), i < 36 ? 3 : 1));
    const few = Array.from({ length: 4 }, (_, i) => review(`k${i}`, at(1), i < 2 ? 3 : 1));
    expect(steadyRetention([...first, ...year, ...few], now)).toMatchObject({ n: 44, success: 38 });
    const many = Array.from({ length: 20 }, (_, i) => review(`k${i}`, at(1), i < 10 ? 3 : 1));
    expect(steadyRetention([...first, ...year, ...many], now)).toMatchObject({ n: 20, success: 10 });
  });

  it('gün çizelgesinde kart günde bir kez, ilk denemesiyle sayılır', () => {
    const now = new Date(2026, 9, 20, 12);
    const at = (day: number, h: number) => new Date(2026, 9, day, h).toISOString();
    const d = derive(
      [card('tarih-0001'), card('bilim-0001')],
      [
        review('tarih-0001', at(18, 10), 1),
        review('tarih-0001', at(18, 11), 3),
        review('bilim-0001', at(20, 10), 3),
        review('silinmis-0001', at(20, 10), 3),
        review('bilim-0001', at(1, 10), 3), // on dört günden eski
      ],
    );
    const { past } = dayStars(d, now);
    expect(past).toHaveLength(14);
    expect(past[11].stars).toEqual([{ cardId: 'tarih-0001', domain: 'tarih', ok: false }]);
    expect(past[13].stars).toEqual([{ cardId: 'bilim-0001', domain: 'bilim', ok: true }]);
    expect(past.reduce((a, x) => a + x.stars.length, 0)).toBe(2);
  });

  it('noktalar en kalabalık günde de sütuna sığar', () => {
    for (const w of [8, 11.5, 27])
      for (const n of [1, 10, 30, 90]) {
        const s = dotSize(w, n);
        const perRow = Math.max(1, Math.floor((w + 2) / (s + 2)));
        expect(s).toBeLessThanOrEqual(Math.max(2, w));
        if (s > 2) expect(Math.ceil(n / perRow) * (s + 2)).toBeLessThanOrEqual(150);
      }
  });

  it('güven sonuçları eskiden yeniye ve sınırla gelir', () => {
    const rs = [1, 3, 3].map((r, i) => review(`k${i}`, `2026-10-1${i}T09:00:00Z`, r as 1 | 3, { confidence: 3 }));
    expect(answerTrail(rs, 3)).toEqual([false, true, true]);
    expect(answerTrail(rs, 3, 2)).toEqual([true, true]);
    expect(answerTrail(rs, 1)).toEqual([]);
  });

  it('tahmin, gecikmiş kartları bugüne koyar', () => {
    const d = derive([card('tarih-0001')], [review('tarih-0001', '2026-01-01T10:00:00Z', 3)]);
    const { next } = dayStars(d, new Date('2026-10-20T12:00:00Z'));
    expect(next[0].stars).toEqual([{ cardId: 'tarih-0001', domain: 'tarih', ok: null }]);
    expect(next.slice(1).every((x) => x.stars.length === 0)).toBe(true);
    expect(cardPhase(d.states[0])).toBe('tekrar');
    const missed = derive([card('tarih-0001')], [review('tarih-0001', '2026-01-01T10:00:00Z', 1)]);
    expect(cardPhase(missed.states[0])).toBe('ogreniliyor');
  });
});

describe('bilimsel dayanak', () => {
  it('kanıta dayandığı söylenen her kuralın kaynağı vardır', () => {
    for (const e of EVIDENCE) {
      if (e.strength !== 'secim') expect(e.sources.length, e.id).toBeGreaterThan(0);
      for (const s of e.sources) expect(sourceUrl(s), e.id).toMatch(/^https:\/\/(doi\.org\/10\.\d{4,}\/|github\.com\/)\S+$/);
    }
    expect(new Set(EVIDENCE.map((e) => e.id)).size).toBe(EVIDENCE.length);
  });
});

describe('şema', () => {
  it('hangisi kartında cevap seçeneklerde olmalı', () => {
    const bad = CardSchema.safeParse(card('sanat-0001', { type: 'hangisi', options: ['A', 'B'], answer: 'C' }));
    expect(bad.success).toBe(false);
    const good = CardSchema.safeParse(card('sanat-0001', { type: 'hangisi', options: ['A', 'B'], answer: 'B' }));
    expect(good.success).toBe(true);
  });

  it('id alan adıyla başlamalı', () => {
    expect(CardSchema.safeParse(card('tarih-0001', { domain: 'bilim' })).success).toBe(false);
    expect(CardSchema.safeParse(card('siyaset-toplum-0001')).success).toBe(true);
  });

  it('görsel alanı: varsayılan cevaptan sonra, yalnızca Wikimedia', () => {
    const image = {
      src: 'https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/X.jpg/960px-X.jpg',
      page: 'https://commons.wikimedia.org/wiki/File:X.jpg',
      alt: 'Bir caminin dış görünüşü',
      credit: 'Bilinmeyen · Kamu malı',
    };
    const ok = CardSchema.safeParse({ ...card('sanat-0001'), image });
    expect(ok.success).toBe(true);
    expect(ok.data?.image?.show).toBe('cevap');
    const soru = CardSchema.safeParse({ ...card('sanat-0001'), image: { ...image, show: 'soru', w: 960, h: 640 } });
    expect(soru.data?.image?.show).toBe('soru');
    const foreign = CardSchema.safeParse({ ...card('sanat-0001'), image: { ...image, src: 'https://example.com/x.jpg' } });
    expect(foreign.success).toBe(false);
  });

  it('görselsiz eski kart aynen ayrışır', () => {
    const r = CardSchema.safeParse(card('tarih-0001'));
    expect(r.success).toBe(true);
    expect(r.data?.image).toBeUndefined();
  });

  it('bozuk olay satırlarını atlar', () => {
    const good = JSON.stringify(review('a', '2026-10-10T09:00:00Z', 3));
    const { events, errors } = parseEvents(`${good}\n{bozuk\n{"type":"yok"}\n`);
    expect(events).toHaveLength(1);
    expect(errors).toHaveLength(2);
  });

  it('dosya adı ve cihaz adı', () => {
    expect(slugDevice('Baybars Telefonu')).toBe('baybars-telefonu');
    expect(slugDevice('İş Bilgisayarı')).toBe('is-bilgisayari');
    expect(eventFilePath('2026-10-26T10:00:00Z', 'telefon')).toBe('kayit/2026-10-telefon.jsonl');
  });
});
