import type { AppEvent } from '../lib/schema';

/** Satırın üst düzey olay kimliği. Okuma olaylarında iç içe `reading.id` de olduğu için düz arama yanlış alanı bulabilir. */
function lineId(line: string): string | undefined {
  try {
    const id = (JSON.parse(line) as { id?: unknown }).id;
    return typeof id === 'string' ? id : undefined;
  } catch {
    return undefined;
  }
}

/**
 * `old` dökümünde olup `fresh` dökümünde olmayan olaylar. Şemadan geçmemiş ham halleriyle: başka bir cihazdaki daha
 * yeni sürümün eklediği alan ya da olay türü yeniden gönderilirken kaybolmasın.
 */
export function missingLines(old: string, fresh: string): AppEvent[] {
  if (fresh.startsWith(old)) return []; // yalnızca eklenmiş: olağan durum
  const have = new Set(fresh.split(/\r?\n/).map(lineId));
  const out: AppEvent[] = [];
  for (const line of old.split(/\r?\n/)) {
    const id = lineId(line);
    if (!id || have.has(id)) continue;
    const e = JSON.parse(line) as AppEvent;
    // Hangi dosyaya yazılacağı bilinmeyen satır gönderilemez
    if (/^\d{4}-\d{2}/.test(e.ts) && /^[a-z0-9-]+$/.test(e.device)) out.push(e);
  }
  return out;
}

/** Var olan satırlara dokunmadan, henüz olmayan olayları JSONL dosyasının sonuna ekler */
export function mergeJsonl(existing: string, events: ReadonlyArray<{ id: string }>): string {
  const ids = new Set<string>();
  for (const line of existing.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const id = lineId(line);
    if (id) ids.add(id);
  }
  const fresh = events.filter((e) => !ids.has(e.id)).map((e) => JSON.stringify(e));
  if (!fresh.length) return existing;
  const head = existing.length && !existing.endsWith('\n') ? `${existing}\n` : existing;
  return `${head}${fresh.join('\n')}\n`;
}
