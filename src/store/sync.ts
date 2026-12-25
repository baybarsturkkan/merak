import {
  EventSchema,
  eventFilePath,
  parseDeck,
  parseEvents,
  parseGuide,
  type AppEvent,
  type Card,
  type Guide,
  type EventInput,
} from '../lib/schema';
import { newId } from '../lib/dates';
import { BusyError, missingLines, OfflineError, type FileContent, type RemoteFile, type Store } from './types';

/** Kalıcı anahtar-değer deposu (tarayıcıda IndexedDB, testte bellek) */
export interface KV {
  get<T>(key: string): Promise<T | undefined>;
  set(key: string, value: unknown): Promise<void>;
  /** Oku–değiştir–yaz tek işlemde: aynı anda açık sekmeler birbirinin yazdığını ezmesin */
  update<T>(key: string, fn: (old: T | undefined) => T): Promise<void>;
}

/** Kimliğe göre birleşim; sıra korunur, ilk gelen kalır */
function unionById(a: AppEvent[], b: AppEvent[]): AppEvent[] {
  const seen = new Set<string>();
  const out: AppEvent[] = [];
  for (const e of [...a, ...b]) {
    if (seen.has(e.id)) continue;
    seen.add(e.id);
    out.push(e);
  }
  return out;
}

/** `cevrimdisi` ve `gecici` kendiliğinden düzelir, `hata` kullanıcıyı bekler */
export type SyncState = 'hazir' | 'senkron' | 'cevrimdisi' | 'gecici' | 'hata';

export interface SyncStatus {
  state: SyncState;
  pending: number;
  /** Bu oturumda en son ne zaman eşitlendi */
  lastSync?: string;
  /** Önceki oturumların en son eşitlenmesi */
  previousSync?: string;
  message?: string;
  /** Bekleyen cevaplar tarayıcıda saklanamıyor (gizli sekme, dolu telefon): sekme kapanınca kaybolurlar */
  noStorage?: boolean;
  /** Cihazın saati GitHub’ınkinden sapıyor: tekrar günleri yanlış hesaplanır */
  wrongClock?: boolean;
  /** Kullanıcıyı bekleyen son hata (ör. süresi dolmuş token); bir eşitleme başarılı olana dek durur */
  stuck?: string;
}

export interface Snapshot {
  cards: Card[];
  events: AppEvent[];
  guides: Guide[];
  problems: string[];
}

type ParsedFile = { cards?: Card[]; events?: AppEvent[]; guide?: Guide; errors: string[] };

/**
 * Önbellek + gönderim kuyruğu.
 * - Okuma: dosya listesini alır, yalnızca SHA'sı değişen dosyaları indirir.
 * - Yazma: olaylar önce kuyruğa (kalıcı) girer, sonra cihazın aylık dosyasına eklenir.
 * Çevrimdışıyken uygulama önbellekten çalışır, kuyruk bağlantı gelince boşalır.
 */
export class SyncEngine {
  private files: Record<string, FileContent> = {};
  private outbox: AppEvent[] = [];
  /** Dosya nesnesine bağlı: aynı sha’nın içeriği, saklanan kayıp satırlarla başka olabilir */
  private parsed = new WeakMap<FileContent, ParsedFile>();
  private listeners = new Set<() => void>();
  private running: Promise<void> | null = null;
  private snap: Snapshot | null = null;
  /** Bu sekmenin gönderdiği olaylar: depodaki kuyruğa geri girmesinler */
  private sent = new Set<string>();
  private outboxWrites: Promise<void> = Promise.resolve();
  /** Son çekme bitmedi: tek başına gönderim “hazır” dedirtmesin, eksik kalanlar da insin */
  private behind = true;
  private stopped = false;
  private previous?: SyncEngine;
  status: SyncStatus = { state: 'hazir', pending: 0 };

  /**
   * `previous`: bu sekmenin önceki bağlantısı. Depo aynıysa (token yenilendi, cihazın adı değişti) eldeki dosyalar
   * ve bekleyen cevaplar ondan alınır; tarayıcıda saklanamamış cevaplar başka hiçbir yerde yoktur.
   */
  constructor(
    private store: Store,
    readonly device: string,
    private kv: KV,
    previous?: SyncEngine | null,
  ) {
    if (previous?.store.id !== store.id) return;
    this.previous = previous;
    this.takeOver(previous);
    const { noStorage, wrongClock, lastSync, previousSync } = previous.status;
    this.status = { state: 'hazir', pending: this.outbox.length, noStorage, wrongClock, lastSync, previousSync };
  }

  private takeOver(p: SyncEngine) {
    this.files = { ...p.files };
    this.outbox = [...p.outbox];
    this.sent = new Set(p.sent);
  }

  private get keyFiles() {
    return `files:${this.store.id}`;
  }
  private get keyOutbox() {
    return `outbox:${this.store.id}`;
  }
  private get keyLast() {
    return `son:${this.store.id}`;
  }

  /** Saklanamayan önbellek yeniden iner: kayıp sayılmaz, kullanıcı uyarılmaz */
  private async save(key: string, value: unknown): Promise<void> {
    if (!this.stopped) await this.kv.set(key, value).catch(() => {});
  }

  private saveFiles(): Promise<void> {
    return this.save(this.keyFiles, this.files);
  }

  /**
   * Tarayıcıda saklananları yükler. Depolama kapalı, dolu ya da bozuk olabilir (gizli sekme, dolu telefon):
   * uygulama yine açılır ve cevaplar GitHub’a gider, kullanıcı yalnızca uyarılır.
   */
  async init(): Promise<void> {
    this.stopped = false;
    // Öncekinin son anda aldığı cevaplar da gelsin
    if (this.previous) this.takeOver(this.previous);
    this.previous = undefined;
    let closed = false;
    const load = async <T,>(key: string): Promise<T | undefined> => {
      try {
        return await this.kv.get<T>(key);
      } catch {
        closed = true;
      }
    };
    const files = await load<Record<string, FileContent>>(this.keyFiles);
    const waiting = (await load<AppEvent[]>(this.keyOutbox)) ?? [];
    const previousSync = this.status.previousSync ?? (await load<string>(this.keyLast));
    if (!Object.keys(this.files).length) this.files = files ?? {};
    this.outbox = unionById(waiting, this.outbox).filter((e) => !this.sent.has(e.id));
    this.status = { ...this.status, pending: this.outbox.length, noStorage: closed || this.status.noStorage, previousSync };
    if (this.outbox.length > waiting.length) void this.persistOutbox();
    this.emit();
  }

  /**
   * Bağlantı değişti ya da cihazdan çıkıldı: süren iş bitse de tarayıcıya artık hiçbir şey yazılmaz.
   * Yoksa silinen kartlar ve kayıtlar geri gelirdi.
   */
  stop(): void {
    this.stopped = true;
  }

  /**
   * Kuyruğu depoya yazar. Her sekmenin kendi bellekteki kuyruğu var; düz `set` başka bir
   * sekmenin henüz göndermediği olayları silerdi. Bu yüzden depodaki kuyrukla birleştirilir,
   * yalnızca gönderilmiş olaylar çıkarılır.
   */
  private persistOutbox(): Promise<void> {
    this.outboxWrites = this.outboxWrites.then(async () => {
      if (this.stopped) return;
      // Uyarı yalnızca bu yazmaya bakar: dolu depoda okumak yine çalışır, cevap ise saklanamaz
      const failed = await this.kv
        .update<AppEvent[]>(this.keyOutbox, (stored) =>
          unionById(stored ?? [], this.outbox).filter((e) => !this.sent.has(e.id)),
        )
        .then(
          () => false,
          () => true,
        );
      if (failed !== !!this.status.noStorage) this.setStatus({ noStorage: failed || undefined });
    });
    return this.outboxWrites;
  }

  /** Başka sekmelerin bırakıp gönderemediği olayları da kuyruğa al */
  private async adoptStoredOutbox(): Promise<void> {
    const saved = await this.kv.get<AppEvent[]>(this.keyOutbox).catch(() => undefined);
    const stored = (saved ?? []).filter((e) => !this.sent.has(e.id));
    const merged = unionById(this.outbox, stored);
    if (merged.length !== this.outbox.length) {
      this.outbox = merged;
      this.emit();
    }
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(dataChanged = true) {
    if (dataChanged) this.snap = null;
    for (const fn of this.listeners) fn();
  }

  private setStatus(patch: Partial<SyncStatus>) {
    this.status = { ...this.status, ...patch, pending: this.outbox.length };
    this.emit(false);
  }

  hasData(): boolean {
    return Object.keys(this.files).length > 0 || this.outbox.length > 0;
  }

  /** Önbellekteki dosyalar + kuyruktaki olaylar */
  snapshot(): Snapshot {
    if (this.snap) return this.snap;
    const cards: Card[] = [];
    const events: AppEvent[] = [];
    const guides: Guide[] = [];
    const problems: string[] = [];
    for (const [path, file] of Object.entries(this.files).sort(([a], [b]) => a.localeCompare(b))) {
      let p = this.parsed.get(file);
      if (!p) {
        if (path.startsWith('kartlar/')) {
          const r = parseDeck(file.content);
          p = { cards: r.cards, errors: r.errors };
        } else if (path.startsWith('rehber/')) {
          p = parseGuide(file.content);
        } else {
          const r = parseEvents(file.content);
          p = { events: r.events, errors: r.errors };
        }
        this.parsed.set(file, p);
      }
      if (p.cards) cards.push(...p.cards);
      if (p.events) events.push(...p.events);
      if (p.guide) guides.push(p.guide);
      for (const e of p.errors) problems.push(`${path}: ${e}`);
    }
    // Kuyrukta bu sürümün tanımadığı ya da bozuk bir kayıt da bekliyor olabilir: gönderilir ama hesaba katılmaz
    for (const e of this.outbox) if (EventSchema.safeParse(e).success) events.push(e);
    this.snap = { cards, events, guides, problems };
    return this.snap;
  }

  /**
   * Yeni olay: anında uygulamaya yansır, kuyruğa girer. Şemaya uymayan olay alınmaz (null):
   * depoya yazılsa bir daha okunamaz, sessizce kaybolurdu.
   */
  record(input: EventInput): AppEvent | null {
    const event = { ...input, id: newId(), ts: new Date().toISOString(), device: this.device } as AppEvent;
    if (!EventSchema.safeParse(event).success) return null;
    this.outbox.push(event);
    void this.persistOutbox();
    this.status = { ...this.status, pending: this.outbox.length };
    this.emit();
    return event;
  }

  /** Önce kuyruğu gönderir, sonra uzak değişiklikleri çeker */
  sync(): Promise<void> {
    return this.exclusive(async () => {
      await this.doPush();
      await this.doPull();
      if (this.outbox.length) await this.doPush();
    });
  }

  push(): Promise<void> {
    return this.behind ? this.sync() : this.exclusive(() => this.doPush());
  }

  private async exclusive(job: () => Promise<boolean | void>): Promise<void> {
    while (this.running) await this.running.catch(() => {});
    const before = this.status;
    this.setStatus({ state: 'senkron', message: undefined });
    this.running = (async () => {
      try {
        // Gönderecek bir şey yoksa ağa çıkılmamıştır: önceki durum (ör. süresi dolmuş token) örtülmesin
        if ((await job()) === false) this.setStatus({ state: before.state, message: before.message });
        else {
          const lastSync = new Date().toISOString();
          this.setStatus({ state: 'hazir', lastSync, message: undefined, stuck: undefined });
          await this.save(this.keyLast, lastSync);
        }
      } catch (e) {
        if (e instanceof OfflineError) this.setStatus({ state: 'cevrimdisi', message: e.message });
        else if (e instanceof BusyError) this.setStatus({ state: 'gecici', message: e.message });
        else this.setStatus({ state: 'hata', message: (e as Error).message, stuck: (e as Error).message });
      }
      const wrongClock = !!this.store.clockSkew;
      if (wrongClock !== !!this.status.wrongClock) this.setStatus({ wrongClock });
    })();
    try {
      await this.running;
    } finally {
      this.running = null;
    }
  }

  /** Ağa hiç çıkılmadıysa false */
  private async doPush(): Promise<boolean> {
    await this.outboxWrites;
    await this.adoptStoredOutbox();
    if (!this.outbox.length) return false;
    const groups = new Map<string, AppEvent[]>();
    for (const e of this.outbox) {
      const path = eventFilePath(e.ts, e.device);
      const list = groups.get(path) ?? [];
      list.push(e);
      groups.set(path, list);
    }
    for (const [path, events] of groups) {
      const known = this.files[path];
      const result = await this.store.append(path, events, known);
      for (const e of events) this.sent.add(e.id);
      this.outbox = this.outbox.filter((e) => !this.sent.has(e.id));
      // Dosya biz yazmadan önce eskiye dönmüş olabilir: birleşen içerikte eksik kalan satırlar da atılmaz
      if (known?.sha) this.keepLost(known.content, result.content);
      this.files[path] = result;
      await this.saveFiles();
      await this.persistOutbox();
      this.emit();
    }
    return true;
  }

  /**
   * Kayıt dosyalarından satır silinmez. Depodaki dosya eskiye dönmüşse (geri alınmış, üstüne yazılmış ya da
   * kaybolmuş) eksik kalan olaylar atılmaz, yeniden gönderilir. Öteki cihazlarınkiler de: o cihaz artık
   * kullanılmıyor ya da adı değişmiş olabilir. Aynı kaydı iki cihaz gönderse de dosyaya bir kez yazılır.
   */
  private keepLost(old: string, fresh: string): void {
    const lost = missingLines(old, fresh);
    for (const e of lost) this.sent.delete(e.id);
    if (lost.length) this.outbox = unionById(this.outbox, lost);
  }

  private async doPull(): Promise<void> {
    this.behind = true;
    const remote = await this.store.list();
    const hasDeck = (paths: string[]) => paths.some((p) => p.startsWith('kartlar/'));
    // Kart dosyalarının hepsi birden yoksa depo boşalmıştır ya da yanlış yere bakılıyordur
    if (hasDeck(Object.keys(this.files)) && !hasDeck(remote.map((f) => f.path))) {
      throw new Error('Depo boş görünüyor. Kartların bu cihazda duruyor; bağlantıyı Ayarlar’dan kontrol et.');
    }
    let changed = false;
    const waiting = this.outbox.length;
    const seen = new Set<string>();
    for (const f of remote) seen.add(f.path);
    // Önce kayıtlar, sonra kartlar. Kayıtlar eksikken inen kartlar “yeni” görünür, verilen cevap da ön test
    // diye yazılırdı; bu yüzden bir kayıt dosyası inmezse kartlara geçilmez.
    // Değişenler altışar altışar iner: ilk açılışta yirmi küsur dosya sırayla beklenmesin
    const stale = remote.filter((f) => this.files[f.path]?.sha !== f.sha);
    const isLog = (f: RemoteFile) => f.path.startsWith('kayit/');
    const batches: RemoteFile[][] = [];
    for (const group of [stale.filter(isLog), stale.filter((f) => !isLog(f))]) {
      for (let i = 0; i < group.length; i += 6) batches.push(group.slice(i, i + 6));
    }
    let failed: PromiseRejectedResult | undefined;
    for (const batch of batches) {
      const results = await Promise.allSettled(
        batch.map(async (f) => {
          const content = await this.store.read(f);
          const old = this.files[f.path];
          // sha boşsa kullanıcı “yeniden indir” demiştir: depodaki olduğu gibi alınır
          if (isLog(f) && old?.sha) this.keepLost(old.content, content);
          this.files[f.path] = { sha: f.sha, content };
          changed = true;
        }),
      );
      failed = results.find((r) => r.status === 'rejected');
      if (failed) break;
    }
    for (const path of Object.keys(this.files)) {
      if (seen.has(path)) continue;
      const old = this.files[path];
      if (path.startsWith('kayit/') && old.sha) this.keepLost(old.content, '');
      delete this.files[path];
      changed = true;
    }
    if (this.outbox.length !== waiting) {
      changed = true;
      await this.persistOutbox();
    }
    if (changed) {
      await this.saveFiles();
      this.emit();
    }
    // İnenler yerine kondu; kalanlar için hata gösterilir ve sonra yeniden denenir
    if (failed) throw failed.reason;
    this.behind = false;
  }

  /**
   * Ayarlar'daki "yeniden indir" için: bütün dosyalar eskimiş sayılır ve sonraki eşitlemede yeniden iner.
   * Eldeki içerik yenisi gelene kadar durur; indirme yarıda kalırsa kartsız kalınmaz.
   */
  async redownload(): Promise<void> {
    await this.store.list();
    for (const [path, f] of Object.entries(this.files)) this.files[path] = { ...f, sha: '' };
    await this.sync();
  }
}

export function memoryKV(): KV & { data: Map<string, unknown> } {
  const data = new Map<string, unknown>();
  return {
    data,
    async get<T>(key: string) {
      return structuredClone(data.get(key)) as T | undefined;
    },
    async set(key: string, value: unknown) {
      data.set(key, structuredClone(value));
    },
    async update<T>(key: string, fn: (old: T | undefined) => T) {
      data.set(key, structuredClone(fn(structuredClone(data.get(key)) as T | undefined)));
    },
  };
}
