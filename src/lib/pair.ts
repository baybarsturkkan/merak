import { b64uDecode, b64uEncode } from './b64u';

/**
 * Telefonu bağlama: bilgisayardaki bağlantı bilgisi karekoda konur.
 * Karekod tek başına işe yaramaz; içindekiler 10 karakterlik bir kodla şifrelidir (PBKDF2 + AES-GCM).
 * İkisi ekranda aynı anda görünmez: tek bir fotoğraf ya da ekran görüntüsü depoyu açmasın. Kod uzunluğu
 * karekodu ele geçirenin denemelerine göredir: 8 karakteri yüz ekran kartı günlerde, 10 karakteri yıllarda bulur.
 * Karekod bir adres değildir: token hiçbir zaman bir bağlantıya ya da tarayıcı geçmişine girmez.
 */

export interface PairPayload {
  repo: string;
  token: string;
  branch?: string;
}

const PREFIX = 'MERAK1.';
/** Karışan karakterler yok: 0/O, 1/I/L */
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
export const CODE_LENGTH = 10;
const ITERATIONS = 600_000;

export function makeCode(): string {
  let out = '';
  while (out.length < CODE_LENGTH) {
    const [b] = crypto.getRandomValues(new Uint8Array(1));
    // Her karakter eşit olasılıkla gelsin
    if (b < ALPHABET.length * Math.floor(256 / ALPHABET.length)) out += ALPHABET[b % ALPHABET.length];
  }
  return out;
}

/** "abcde 23456" → "ABCDE23456" */
export function cleanCode(typed: string): string {
  return typed.toUpperCase().replace(/[^0-9A-Z]/g, '');
}

export const showCode = (code: string) => `${code.slice(0, CODE_LENGTH / 2)} ${code.slice(CODE_LENGTH / 2)}`;
export const isPairText = (text: string) => text.startsWith(PREFIX);

async function keyFor(code: string, salt: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  const raw = await crypto.subtle.importKey('raw', new TextEncoder().encode(code), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ITERATIONS },
    raw,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function seal(payload: PairPayload, code: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const body = new TextEncoder().encode(JSON.stringify(payload));
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await keyFor(code, salt), body));
  const all = new Uint8Array(28 + sealed.length);
  all.set(salt);
  all.set(iv, 16);
  all.set(sealed, 28);
  return PREFIX + b64uEncode(all);
}

export async function unseal(text: string, code: string): Promise<PairPayload> {
  if (!isPairText(text)) throw new Error('Bu karekod Merak’a ait değil.');
  const all = b64uDecode(text.slice(PREFIX.length));
  let plain: ArrayBuffer;
  try {
    const key = await keyFor(cleanCode(code), all.slice(0, 16));
    plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: all.slice(16, 28) }, key, all.slice(28));
  } catch {
    throw new Error(`Kod uymadı. Bilgisayarda çıkan ${CODE_LENGTH} karakteri yeniden yaz.`);
  }
  const p = JSON.parse(new TextDecoder().decode(plain)) as Partial<PairPayload>;
  if (!p.repo || !p.token) throw new Error('Karekod eksik. Bilgisayarda yeni bir tane oluştur.');
  return { repo: p.repo, token: p.token, ...(p.branch ? { branch: p.branch } : {}) };
}
