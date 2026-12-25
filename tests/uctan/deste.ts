import type { Card, Domain } from '../../src/lib/schema';
import { DOMAINS } from '../../src/lib/schema';

/** Uçtan uca testlerin destesi: kişisel veri içermez, ağ istemez (görseller sahte) */

const image = (n: number, show: 'soru' | 'cevap') => ({
  src: `https://upload.wikimedia.org/sahte/${n}.svg`,
  page: `https://commons.wikimedia.org/wiki/File:Sahte_${n}.svg`,
  alt: `Deneme görseli ${n}`,
  credit: 'Deneme · Kamu malı',
  show,
  w: 960,
  h: 640,
});

export function deck(): Record<Domain, Card[]> {
  const out = {} as Record<Domain, Card[]>;
  DOMAINS.forEach((domain, d) => {
    out[domain] = Array.from({ length: 4 }, (_, i): Card => {
      const n = d * 4 + i;
      const base: Card = {
        id: `${domain}-000${i + 1}`,
        type: 'soru',
        domain,
        tags: [],
        context: `Bu, ${n + 1}. deneme kartının bağlamıdır.`,
        question: `${n + 1}. deneme sorusunun cevabı nedir?`,
        answer: `Yanıt ${n + 1}`,
        why: `Bu açıklama ${n + 1}. kartın neden böyle olduğunu anlatır.`,
        label: `Deneme olayı ${n + 1}`,
        when: { from: 1000 + n * 23 },
        where: { name: `Yer ${n + 1}`, lat: -50 + ((n * 37) % 100), lon: -170 + ((n * 83) % 340) },
        level: ((n % 3) + 1) as 1 | 2 | 3,
        createdAt: '2026-10-01T00:00:00.000Z',
        createdBy: 'seed',
      };
      if (i === 1) base.image = image(n, d % 3 === 0 ? 'soru' : 'cevap');
      if (i === 2) base.image = image(n, 'cevap');
      if (i === 3) return { ...base, type: 'hangisi', options: [`Yanıt ${n + 1}`, 'Birinci çeldirici', 'İkinci çeldirici'] };
      return base;
    });
  });
  return out;
}

export function guide() {
  return {
    area: 'tarih',
    updatedAt: '2026-10-01',
    intro: 'Deneme rehberi: bu alana nereden başlanacağını iki cümleyle anlatır.',
    path: [{ title: 'Başlangıç', text: 'Önce bunu oku.', items: ['tarih-k01'] }],
    tips: ['Kısa kısa oku.'],
    items: [
      { id: 'tarih-k01', title: 'Deneme kitabı', author: 'Deneme Yazarı', kind: 'kitap', level: 'baslangic', lang: 'tr', why: 'Denemek için yazılmış, gerçek olmayan bir kaynak.' },
      { id: 'tarih-k02', title: 'Deneme podcast’i', kind: 'podcast', level: 'orta', lang: 'tr', free: true, url: 'https://example.com/', why: 'Denemek için yazılmış, gerçek olmayan ikinci bir kaynak.' },
    ],
  };
}
