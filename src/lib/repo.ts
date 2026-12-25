import { localDateKey } from './dates';

/** Adres olarak yapıştırılan depo da kabul edilir: https://github.com/ben/veri.git → ben/veri */
export function cleanRepo(typed: string): string {
  return typed
    .trim()
    .replace(/^(https?:\/\/)?(www\.)?github\.com\//i, '')
    .replace(/\/+$/, '')
    .replace(/\.git$/i, '');
}

export const isRepo = (repo: string) => /^[\w-][\w.-]*\/[\w-][\w.-]*$/.test(repo);

/**
 * GitHub’ın token formu, alanları dolu açılır; geriye depoyu seçmek kalır. Süre, izin verilen en uzun
 * sınırlı süredir (366 gün). Ad tarihlidir: GitHub aynı adla ikinci token’a izin vermez.
 */
export function newTokenUrl(now: Date): string {
  const q = new URLSearchParams({ name: `Merak ${localDateKey(now)}`, expires_in: '366', contents: 'write' });
  return `https://github.com/settings/personal-access-tokens/new?${q}`;
}
