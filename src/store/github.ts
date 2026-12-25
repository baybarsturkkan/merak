import type { AppEvent } from '../lib/schema';
import {
  AuthError,
  BusyError,
  NotFoundError,
  OfflineError,
  b64decode,
  b64encode,
  isDataFile,
  mergeJsonl,
  type FileContent,
  type RemoteFile,
  type Store,
} from './types';

export interface GithubConfig {
  /** "kullanici/depo" */
  repo: string;
  token: string;
  branch?: string;
}

const API = 'https://api.github.com';

/** Yanıt vermeyen istek sonraki eşitlemeleri kilitlemesin. Yazma, yavaş telefonda daha uzun sürebilir. */
const TIMEOUT_MS = { read: 25_000, write: 60_000 } as const;

/** GitHub, istek sınırını 403 ile de bildirir; bu, izin eksikliği değildir */
async function isRateLimit(res: Response): Promise<boolean> {
  if (res.status === 429) return true;
  if (res.status !== 403) return false;
  if (res.headers.get('x-ratelimit-remaining') === '0' || res.headers.has('retry-after')) return true;
  const body = await res
    .clone()
    .text()
    .catch(() => '');
  return /rate limit/i.test(body);
}

/** Yarım kalan ya da GitHub'dan gelmeyen (ör. otel ağının giriş sayfası) yanıt, bağlantı sorunudur */
async function readJson<T>(res: Response): Promise<T> {
  try {
    return (await res.json()) as T;
  } catch {
    throw new OfflineError("GitHub'dan yanıt alınamadı");
  }
}

function encodePath(p: string): string {
  return p.split('/').map(encodeURIComponent).join('/');
}

/**
 * GitHub REST API üzerinden veri deposu.
 * Okuma: Git Trees (tek istekte tüm SHA'lar) + Blobs. Yazma: Contents API (PUT).
 */
/**
 * Cihaz saatinin kabaca kaç saniye saptığı; ayırt edilemiyorsa 0. GitHub’ın istek sınırı bir saatlik pencerelerle
 * sıfırlanır: bildirdiği an, doğru bir saate göre şimdi ile bir saat sonrası arasında olmalıdır.
 */
export function clockSkew(reset: string | null, now: number): number {
  const at = Number(reset);
  if (!reset || !Number.isFinite(at)) return 0;
  const s = now / 1000;
  const slack = 300;
  if (s > at + slack) return s - at;
  if (s < at - 3600 - slack) return s - (at - 3600);
  return 0;
}

export class GithubStore implements Store {
  readonly kind = 'github' as const;
  readonly id: string;
  clockSkew = 0;
  private branch?: string;
  private fetcher: typeof fetch;

  constructor(
    private cfg: GithubConfig,
    fetcher?: typeof fetch,
    private timeouts: { read: number; write: number } = TIMEOUT_MS,
  ) {
    this.id = `github:${cfg.repo.toLowerCase()}`;
    this.branch = cfg.branch;
    this.fetcher = fetcher ?? ((...args) => fetch(...args));
  }

  private async api(path: string, init: RequestInit = {}): Promise<Response> {
    let res: Response;
    try {
      res = await this.fetcher(`${API}/repos/${this.cfg.repo}${path}`, {
        ...init,
        cache: 'no-store',
        signal: AbortSignal.timeout?.(init.method === 'PUT' ? this.timeouts.write : this.timeouts.read),
        headers: {
          Accept: 'application/vnd.github+json',
          Authorization: `Bearer ${this.cfg.token}`,
          'X-GitHub-Api-Version': '2022-11-28',
          ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        },
      });
    } catch {
      throw new OfflineError('GitHub’a ulaşılamadı');
    }
    this.clockSkew = clockSkew(res.headers.get('x-ratelimit-reset'), Date.now());
    if (res.status === 401) throw new AuthError('Token geçersiz ya da süresi dolmuş.');
    if (await isRateLimit(res)) {
      throw new BusyError('GitHub istekleri kısa süreliğine sınırladı. Birazdan kendiliğinden yeniden denenecek.');
    }
    if (res.status >= 500) {
      throw new BusyError(`GitHub şu an yanıt veremiyor (${res.status}). Birazdan kendiliğinden yeniden denenecek.`);
    }
    return res;
  }

  /** Bağlantıyı doğrular, varsayılan dalı öğrenir */
  async check(): Promise<{ branch: string; private: boolean; canWrite: boolean }> {
    const res = await this.api('');
    if (res.status === 404 || res.status === 403) {
      throw new NotFoundError("Depo bulunamadı ya da token'ın bu depoya erişimi yok.");
    }
    if (!res.ok) throw new Error(`GitHub yanıtı: ${res.status}`);
    const j = await readJson<{ default_branch: string; private?: boolean; permissions?: { push?: boolean } }>(res);
    this.branch = j.default_branch;
    return {
      branch: j.default_branch,
      private: !!j.private,
      canWrite: j.permissions ? !!j.permissions.push : true,
    };
  }

  private async getBranch(): Promise<string> {
    if (!this.branch) await this.check();
    return this.branch!;
  }

  async list(): Promise<RemoteFile[]> {
    const tree = async () => this.api(`/git/trees/${encodeURIComponent(await this.getBranch())}?recursive=1`);
    let res = await tree();
    if (res.status === 404) {
      // Erişim kalkmış ya da dal adı değişmiş olabilir. check() erişim yoksa anlaşılır hata verir;
      // boş liste dönmek önbellekteki bütün kartları sildirirdi.
      await this.check();
      res = await tree();
      if (res.status === 404) throw new NotFoundError('Depoda veri dalı bulunamadı. Ayarlar’dan bağlantıyı yenile.');
    }
    if (res.status === 409) return []; // boş depo
    if (!res.ok) throw new Error(`Dosya listesi alınamadı: ${res.status}`);
    const j = await readJson<{ tree: Array<{ path: string; type: string; sha: string }> }>(res);
    return j.tree.filter((t) => t.type === 'blob' && isDataFile(t.path)).map((t) => ({ path: t.path, sha: t.sha }));
  }

  async read(file: RemoteFile): Promise<string> {
    const res = await this.api(`/git/blobs/${file.sha}`);
    if (!res.ok) throw new Error(`${file.path} okunamadı: ${res.status}`);
    const j = await readJson<{ content: string; encoding: string }>(res);
    return j.encoding === 'base64' ? b64decode(j.content) : j.content;
  }

  private async getFile(path: string): Promise<FileContent | null> {
    const branch = await this.getBranch();
    const res = await this.api(`/contents/${encodePath(path)}?ref=${encodeURIComponent(branch)}`);
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`${path} okunamadı: ${res.status}`);
    const j = await readJson<{ sha: string; content?: string; size: number }>(res);
    // 1 MB üstü dosyalarda content boş gelir; blob üzerinden oku
    const content = j.content ? b64decode(j.content) : j.size ? await this.read({ path, sha: j.sha }) : '';
    return { sha: j.sha, content };
  }

  async append(path: string, events: AppEvent[], known?: FileContent): Promise<FileContent> {
    const branch = await this.getBranch();
    let current: FileContent | null | undefined = known;
    let vanished = false;
    for (let attempt = 0; attempt < 4; attempt++) {
      if (current === undefined) current = await this.getFile(path);
      const before = current?.content ?? '';
      const next = mergeJsonl(before, events);
      if (current && next === before) return current;

      const device = events[0]?.device ?? 'cihaz';
      const res = await this.api(`/contents/${encodePath(path)}`, {
        method: 'PUT',
        body: JSON.stringify({
          message: `kayıt: ${events.length} olay · ${device}`,
          content: b64encode(next),
          branch,
          ...(current ? { sha: current.sha } : {}),
        }),
      });
      if (res.ok) {
        const j = await readJson<{ content: { sha: string } }>(res);
        return { sha: j.content.sha, content: next };
      }
      if (res.status === 409 || res.status === 422) {
        current = undefined; // dosya değişmiş: yeniden oku, birleştir, tekrar dene
        // İki cihaz aynı anda yazıyorsa aynı ritimde çarpışıp durmasınlar
        await new Promise((r) => setTimeout(r, attempt * 400 * (0.5 + Math.random())));
        continue;
      }
      if (res.status === 404) {
        // Bildiğimiz dosya depodan silinmiş olabilir: bir kez de yeni dosya gibi denenir
        if (current && !vanished) {
          vanished = true;
          current = undefined;
          continue;
        }
        throw new NotFoundError('Depo ya da veri dalı bulunamadı. Ayarlar’da bağlantıyı yeniden kaydet; cevapların bu cihazda bekliyor.');
      }
      if (res.status === 403) {
        throw new AuthError('Token’ın bu depoya yazma izni yok (Contents: Read and write gerekli).');
      }
      throw new Error(`Kayıt gönderilemedi: ${res.status}`);
    }
    throw new BusyError('Kayıt dosyası art arda değişti. Birazdan kendiliğinden yeniden denenecek.');
  }
}
