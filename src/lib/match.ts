/**
 * Yazılan cevabı doğru cevapla karşılaştırır. Sonuç yalnızca ipucudur;
 * notu her zaman kullanıcı verir.
 */

const FOLD: Record<string, string> = {
  ç: 'c',
  ğ: 'g',
  ı: 'i',
  ö: 'o',
  ş: 's',
  ü: 'u',
  â: 'a',
  î: 'i',
  û: 'u',
  é: 'e',
  è: 'e',
  á: 'a',
  à: 'a',
  ó: 'o',
  í: 'i',
  ú: 'u',
  ñ: 'n',
  ä: 'a',
};

// Geriye bakan düzenli ifade (lookbehind) kullanma: eski iPhone’larda uygulama hiç açılmaz
export function normalize(s: string): string {
  return s
    .toLocaleLowerCase('tr-TR')
    .normalize('NFC')
    // Çağın bütün yazımları: M.Ö., İÖ, milattan önce → mö; MS, İ.S., İsa’dan sonra → ms
    .replace(/(^|[^\p{L}])(?:milattan|isa.?dan)\s+(ö|o|s)(?:nce|nra|onra)(?!\p{L})/gu, '$1m$2')
    .replace(/(^|[^\p{L}])m\.\s?([öos])\.?(?!\p{L})/gu, '$1m$2')
    .replace(/(^|[^\p{L}])i\.?\s?([ös])\.?(?=\s?\d)/gu, '$1m$2')
    .replace(/(^|[^\p{L}])m([öos])(?=\d)/gu, '$1m$2 ')
    // 29.05.1453 → 29 mayis 1453
    .replace(/(^|[^\d.,/-])(\d{1,2})[./-](\d{1,2})[./-](\d{3,4})(?!\d)/g, (all, pre, d, m, y) =>
      MONTHS[m - 1] ? `${pre}${Number(d)} ${MONTHS[m - 1]} ${y}` : all,
    )
    // Binlik ayırıcı yalnızca yazımdır (3.000, 3 000, 3000); ondalık virgül değildir: 13,8 ile 138 başka sayıdır
    .replace(/(^|[^\d.,])(\d{1,3}(?:[. ]\d{3}|,000)+)(?!\d)/g, (_, pre, n) => pre + n.replace(/\D/g, ''))
    .replace(/(^|[^\d.,])(\d+)[.,](\d+)(?![.,]?\d)/g, '$1$2virgul$3')
    // Kan grubu: noktalama silinince “0 Rh+” ile “0 Rh−” aynı kalmasın. İşaret ayraçla da yazılır: “0 Rh (−)”
    .replace(/(^|[^\p{L}\p{N}])(0|o|a|b|ab|rh)\s*\(\s*([+−-])\s*\)/gu, '$1$2$3')
    .replace(/(^|[^\p{L}\p{N}])rh\s+([+−-])(?![\p{L}\p{N}])/gu, '$1rh$2')
    .replace(/(^|[^\p{L}\p{N}])(0|o|a|b|ab|rh)([+−-])(?![\p{L}\p{N}])/gu, (_, pre, g, sign) => `${pre}${g} ${sign === '+' ? 'pozitif' : 'negatif'}`)
    .replace(/[çğıöşüâîûéèáàóíúñä]/g, (ch) => FOLD[ch] ?? ch)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** İki yazım arasındaki harf farkı; yan yana iki harfin yer değiştirmesi (“Wrigth”) tek hatadır */
export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  let older: number[] = [];
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) cur[j] = Math.min(cur[j], older[j - 2] + 1);
    }
    older = prev;
    prev = cur;
  }
  return prev[b.length];
}

/** "Mustafa Kemal (Atatürk)" → ["Mustafa Kemal (Atatürk)", "Mustafa Kemal"] */
function variants(answer: string): string[] {
  const out = [answer];
  const noParen = answer.replace(/\([^)]*\)/g, ' ').trim();
  if (noParen && noParen !== answer) out.push(noParen);
  for (const part of answer.split(/\s*(?:\/|;| ya da | veya )\s*/)) {
    if (part && part !== answer) out.push(part);
  }
  return out;
}

export type MatchResult = 'tam' | 'yakin' | 'farkli' | 'bos';

const ROMAN = /^(?=[ivxlcdm])m{0,3}(cm|cd|d?c{0,3})(xc|xl|l?x{0,3})(ix|iv|v?i{0,3})$/;
const ORDINALS = new Set([
  'birinci', 'ikinci', 'ucuncu', 'dorduncu', 'besinci', 'altinci', 'yedinci', 'sekizinci', 'dokuzuncu', 'onuncu',
]);

const NUMBER_WORDS = new Set([
  'iki', 'uc', 'dort', 'bes', 'alti', 'yedi', 'sekiz', 'dokuz', 'on', 'yirmi', 'otuz', 'kirk', 'elli', 'altmis',
  'yetmis', 'seksen', 'doksan', 'yuz', 'bin', 'milyon', 'milyar', 'trilyon', 'cift', 'duzine',
]);
const isNumber = (w: string) => /\d/.test(w) || NUMBER_WORDS.has(w);

const MONTHS = ['ocak', 'subat', 'mart', 'nisan', 'mayis', 'haziran', 'temmuz', 'agustos', 'eylul', 'ekim', 'kasim', 'aralik'];
const UNITS = ['saniye', 'dakika', 'saat', 'gun', 'hafta', 'ay', 'yil', 'yuzyil', 'metre', 'kilometre', 'milyon', 'milyar', 'trilyon'];

const ERAS = ['mo', 'ms'];
const eraOf = (s: string) => s.split(' ').find((w) => ERAS.includes(w));
const withoutEra = (s: string) => s.split(' ').filter((w) => !ERAS.includes(w)).join(' ');

/** İkisinde de aynı kümeden kelime var ama hiçbiri ortak değil: “8 saat” ile “8 dakika”, “29 Mart” ile “29 Mayıs” */
function clash(t: string, candidates: string[], words: readonly string[]): boolean {
  const mine = t.split(' ').filter((w) => words.includes(w));
  const theirs = candidates.flatMap((c) => c.split(' ').filter((w) => words.includes(w)));
  return mine.length > 0 && theirs.length > 0 && !mine.some((w) => theirs.includes(w));
}

/**
 * Harf hatası payı tanınmayan kelimeler: sayılar (1453, 44), çağ kısaltmaları (MÖ, MS), Roma rakamları
 * (II. Mehmed) ve sıra sözcükleri (İkinci Dünya Savaşı). "1435" ≈ "1453" ya da "I" ≈ "II" yakın sayılmamalı.
 */
function keyTokens(normalized: string): string[] {
  return normalized.split(' ').filter((w) => /\d/.test(w) || w === 'mo' || w === 'ms' || ROMAN.test(w) || ORDINALS.has(w));
}

function sameKeys(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const x = [...a].sort();
  const y = [...b].sort();
  return x.every((w, i) => w === y[i]);
}

/** a'daki her anahtar kelime b'de de var mı */
function keysCovered(a: string[], b: string[]): boolean {
  const rest = [...b];
  for (const w of a) {
    const i = rest.indexOf(w);
    if (i < 0) return false;
    rest.splice(i, 1);
  }
  return true;
}

const slack = (length: number) => (length <= 4 ? 0 : length <= 8 ? 1 : Math.floor(length * 0.2));

/** Birbirinin yerine yazılan ünsüzler: sesi yakın olanlar ve Türkçe klavyede yan yana duranlar (aksanlar katlanmış) */
const NEAR = new Set('td pb kg gh ck cj cs sz xs fv vw qk nm iy'.split(' '));
const KEYS = ['qwertyuiopgu', 'asdfghjklsi', 'zxcvbnmoc'];
KEYS.forEach((row, r) =>
  [...row].forEach((ch, i) => {
    for (const n of [row[i + 1], KEYS[r + 1]?.[i - 1], KEYS[r + 1]?.[i]]) if (n) NEAR.add(ch + n);
  }),
);

/**
 * Kısa adda tek ünsüz başka bir addır: “Likya” ≠ “Lidya”, “İzlanda” ≠ “İrlanda”, “Malta” ≠ “Yalta”.
 * Kayan parmak, benzer ses, değişen ünlü, eksik ya da fazla harf yazım hatasıdır.
 */
function slip(typed: string, word: string): boolean {
  if (typed.length !== word.length || word.length > 7) return true;
  const i = [...word].findIndex((ch, k) => ch !== typed[k]);
  // Kalanı da ayrıysa iki harf yer değiştirmiştir
  if (i < 0 || typed.slice(i + 1) !== word.slice(i + 1)) return true;
  const pair = typed[i] + word[i];
  return NEAR.has(pair) || NEAR.has(word[i] + typed[i]) || /^[aeiou]{2}$/.test(pair);
}

/**
 * Yazım hatası mı, başka bir şey mi? Kelime sayısı aynıysa her kelime kendi içinde de tutmalı:
 * “Roma Antlaşması” ile “Lozan Antlaşması” yalnızca uzun ortak kelime yüzünden birbirine benzer.
 * Yazılan, destedeki başka bir cevapsa yanlış yazılmamış, karıştırılmıştır: “Manet” ≠ “Monet”.
 */
function typo(t: string, c: string, others?: ReadonlySet<string>): boolean {
  if (others?.has(t) || levenshtein(t, c) > slack(c.length)) return false;
  const x = t.split(' ');
  const y = c.split(' ');
  if (x.length !== y.length) return true;
  // Tek harfli kelimede pay yok (“A negatif” ≠ “0 negatif”), kısa kelimede bir harf var (“de Vinci”)
  return y.every(
    (w, i) =>
      x[i] === w ||
      (!others?.has(x[i]) &&
        levenshtein(x[i], w) <= Math.max(w.length > 1 ? 1 : 0, slack(w.length)) &&
        slip(stem(x[i]), stem(w))),
  );
}

/** Destedeki bütün cevaplar, kabul edilen yazımlar ve “hangisi?” seçenekleri; `matchAnswer`ın son parametresi */
export function answerBook(cards: Iterable<{ answer: string; accept?: string[]; options?: string[] }>): Set<string> {
  const out = new Set<string>();
  for (const c of cards) for (const a of [c.answer, ...(c.accept ?? []), ...(c.options ?? [])]) for (const v of variants(a)) out.add(normalize(v));
  out.delete('');
  return out;
}

/** Çoğul ve “-li” ekleri: “Sümerliler” ile “Sümerler” aynı cevaptır */
const stem = (normalized: string) =>
  normalized
    .split(' ')
    .map((w) => w.replace(/^(.{4,}?)(?:l[iu])?l[ea]r$/, '$1'))
    .join(' ');

/** Yalnızca önekleriyle ayrılan karşıtlar */
const PREFIXES = [
  ['hiper', 'hipo'],
  ['mikro', 'makro'],
  ['endo', 'egzo', 'ekzo'],
  ['emp', 'eksp'],
];

/** “Dolaylı” ile “dolaysız”, “simetrik” ile “asimetrik” birkaç harf farkla birbirine benzer ama zıttır */
function opposite(a: string, b: string): boolean {
  const x = a.split(' ');
  const y = b.split(' ');
  const clash = (p: string[], q: string[]) =>
    p.some((w) => {
      // Yalnızca sıfatlar ve akımlar: baş harfi düşmüş “(A)tatürk” yazım hatası sayılmalı
      if (/^[^aeiou][aeiou].*(ik|al|ist|izm)$/.test(w) && q.includes(`a${w}`)) return true;
      for (const set of PREFIXES) {
        const mine = set.find((x) => w.startsWith(x));
        if (mine && set.some((x) => x !== mine && q.includes(x + w.slice(mine.length)))) return true;
      }
      const root = w.match(/^(.{3,})s[iu]z$/)?.[1];
      return !!root && q.some((v) => v === root || v === `${root}li` || v === `${root}lu`);
    });
  return clash(x, y) || clash(y, x);
}

/** Hâl ve bildirme ekleri; ünlüyle biten kelimeye kaynaştırma harfiyle gelir */
const AFTER_CONSONANT = /^(?:[dt][ae]n?|n?[iu]n|[iuae]|l[ae])?(?:[dt][iu]r|y?[dt][iu])?$/;
const AFTER_VOWEL = /^(?:d[ae]n?|n[iu]n|y[iuae]|yl[ae])?(?:d[iu]r|yd[iu])?$/;
const AFTER_POSSESSIVE = /^n(?:d[ae]n?|[iuae])(?:d[iu]r|yd[iu])?$/;

/**
 * Kesmesiz yazılmış ek: “Romada”, “Işık hızıdır”, “Boğazında”, “1453te”. Yeni ad türeten ekler sayılmaz
 * (“Romalı”); kaynaştırma harfi aranmasa “Nijerya” “Nijer”e, “Almanya” “Alman”a ek almış sayılırdı.
 * Sayı sözcüklerinde ek aranmaz: “altına” ile “beste” sayı değildir.
 */
function inflected(typed: string, word: string): boolean {
  if (typed.length <= word.length || !typed.startsWith(word)) return false;
  if (NUMBER_WORDS.has(word) || (word.length < 3 && !/^\d+$/.test(word))) return false;
  const ending = typed.slice(word.length);
  if (!/[aeiou]$/.test(word)) return AFTER_CONSONANT.test(ending);
  return AFTER_VOWEL.test(ending) || (/[iu]$/.test(word) && AFTER_POSSESSIVE.test(ending));
}

/**
 * `inner`, `outer` içinde tam kelimeler olarak geçiyor mu? Sayının parçası sayılmaz: “on beş” ⊅ “beş”.
 * `endings`: son kelime ek almış olabilir.
 */
function within(inner: string, outer: string, endings = false): boolean {
  const a = inner.split(' ');
  const b = outer.split(' ');
  for (let i = 0; i + a.length <= b.length; i++) {
    if (!a.every((w, j) => w === b[i + j] || (endings && j === a.length - 1 && inflected(b[i + j], w)))) continue;
    const before = b[i - 1];
    const after = b[i + a.length];
    if (before && isNumber(before) && isNumber(a[0])) continue;
    if (after && isNumber(after) && isNumber(a[a.length - 1])) continue;
    return true;
  }
  return false;
}

/** Boşluksuz yazım; yan yana iki sayı birleşip başka bir sayı olmasın (“19 14” ≠ “1914”) */
const glued = (s: string) => (/\d \d/.test(s) ? s : s.replaceAll(' ', ''));
const shuffled = (s: string) => s.split(' ').sort().join(' ');

/** `others`: destedeki bütün cevaplar (`answerBook`) */
export function matchAnswer(typed: string, answer: string, accept: string[] = [], others?: ReadonlySet<string>): MatchResult {
  const t = normalize(typed);
  if (!t) return 'bos';
  const candidates = [...variants(answer), ...accept].map(normalize).filter(Boolean);

  for (const c of candidates) if (c === t) return 'tam';

  // Bitişik ya da ayrı yazım, kelime sırası (“399 MÖ”)
  for (const c of candidates) if (glued(t) === glued(c) || shuffled(t) === shuffled(c)) return 'yakin';

  // Sayı tutsa da çağ, ay ya da birim yanlışsa yakın sayılmaz; çağı yazmamak yanlış değildir (“399” ↔ “MÖ 399”)
  const era = eraOf(t);
  const eras = candidates.map(eraOf);
  if (era === 'mo' ? !eras.includes('mo') : era === 'ms' && eras.includes('mo') && !eras.includes('ms')) return 'farkli';
  if (!era && candidates.some((c) => withoutEra(c) === t)) return 'yakin';
  if (clash(t, candidates, MONTHS) || clash(t, candidates, UNITS)) return 'farkli';

  const tKeys = keyTokens(t);
  if (candidates.some((c) => opposite(t, c))) return 'farkli';
  for (const c of candidates) {
    if (stem(t) === stem(c)) return 'yakin';
    if (sameKeys(tKeys, keyTokens(c)) && typo(t, c, others)) return 'yakin';
  }

  // Cevap, yazılanın içinde geçiyorsa ("29 Mayıs 1453" ⊃ "1453", "46 kromozom" ⊃ "46", "Romada" ⊃ "Roma").
  // İki harflik cevap cümle içinde aranmaz (“da”, “ir”), rakam aranır.
  // Yazılan başka bir kartın cevabıysa kapsamak yetmez: “Van Gogh”, “Van” gölü değildir.
  for (const c of candidates) {
    if (!others?.has(t) && (c.length >= 3 || /^\d+$/.test(c)) && within(c, t, true)) return 'yakin';
  }
  // Yazılan, uzun cevabın önemli bir kısmını kapsıyorsa
  for (const c of candidates) {
    // ama eksik kalan kısım bir sayı ya da sıra sözcüğüyse değil ("Dünya Savaşı" ⊄ "İkinci Dünya Savaşı")
    if (t.length >= 4 && within(t, c) && t.length / c.length >= 0.5 && keysCovered(keyTokens(c), tKeys))
      return 'yakin';
  }
  return 'farkli';
}
