import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import type { AppEvent, EventInput, Guide } from '../lib/schema';
import { derive, futureEvents, type Derived } from '../lib/state';
import { isDue } from '../lib/srs';
import {
  browserKV,
  clearCache,
  CONNECTION_KEY,
  createDataStore,
  deviceSlug,
  loadConnection,
  saveConnection,
  type Connection,
} from '../store/config';
import { SyncEngine, type Snapshot, type SyncStatus } from '../store/sync';

interface AppState {
  conn: Connection;
  setConn: (c: Connection) => void;
  engine: SyncEngine | null;
  /** Önbellek yüklendi mi */
  ready: boolean;
  /** İlk indirme sürüyor (önbellek boş) */
  loading: boolean;
  status: SyncStatus;
  data: Derived | null;
  problems: string[];
  /** rehber/*.json: alanlara göre kaynak rehberleri */
  guides: Guide[];
  record: (e: EventInput) => AppEvent | undefined;
  sync: () => Promise<void>;
  now: Date;
  /** Bu cihazın saati yanlış: tekrar günleri de yanlış hesaplanır */
  wrongClock: boolean;
  /** Bozulan bağlantı az önce yenilendi; `waiting`: o sırada gönderilmeyi bekleyen kayıt sayısı */
  renewed: { waiting: number } | null;
}

const Ctx = createContext<AppState | null>(null);

const EMPTY: Snapshot = { cards: [], events: [], guides: [], problems: [] };
const IDLE: SyncStatus = { state: 'hazir', pending: 0 };
const noSubscribe = () => () => {};
/** Son kayıttan gönderime kadar. Kapanan sekme gönderim yapamaz; süre uzarsa cevap sonraki açılışa kadar o cihazda kalır. */
const PUSH_DELAY_MS = 2_000;

function useNow(intervalMs: number): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), intervalMs);
    const onVis = () => document.visibilityState === 'visible' && setNow(new Date());
    document.addEventListener('visibilitychange', onVis);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [intervalMs]);
  return now;
}

/** Bağlantı ile onu kullanan eşitleyici birlikte değişir; yenisi eskisinin elindekileri devralır */
function link(conn: Connection, previous?: SyncEngine | null): { conn: Connection; engine: SyncEngine | null } {
  const store = createDataStore(conn);
  return { conn, engine: store ? new SyncEngine(store, deviceSlug(conn), browserKV, previous) : null };
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [{ conn, engine }, setLink] = useState(() => link(loadConnection()));
  const change = useCallback((c: Connection) => setLink((old) => link(c, old.engine)), []);

  // Başka sekmede token yenilendiyse onunla devam edilir; cihazdan çıkıldıysa burada da çıkılır
  useEffect(() => {
    const on = (e: StorageEvent) => {
      if (e.key !== CONNECTION_KEY) return;
      if (e.newValue !== null) return change(loadConnection());
      // Süren eşitleme, öteki sekmenin az önce sildiği kartları ve kayıtları geri yazmasın
      engine?.stop();
      void clearCache().then(() => change(loadConnection()));
    };
    window.addEventListener('storage', on);
    return () => window.removeEventListener('storage', on);
  }, [engine, change]);

  const [ready, setReady] = useState(false);
  /** Kayıt hep geçerli eşitleyiciye gider: eskisini tutan bir düğmeden gelse de */
  const live = useRef(engine);
  useEffect(() => {
    live.current = engine;
    if (!engine) return;
    let alive = true;
    // Token yenilendiyse veriler devralınmıştır: açık çalışma ekranı kapanıp baştan açılmasın
    if (!engine.hasData()) setReady(false);
    void engine.init().then(() => {
      if (!alive) return;
      setReady(true);
      void engine.sync();
    });
    return () => {
      alive = false;
      engine.stop();
    };
  }, [engine]);

  // Uygulama öne gelince çek, arka plana geçince gönder
  useEffect(() => {
    if (!engine) return;
    const onVis = () => void (document.visibilityState === 'visible' ? engine.sync() : engine.push());
    const onOnline = () => void engine.sync();
    const onPageHide = () => void engine.push(); // iOS'ta visibilitychange'den daha güvenilir
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void engine.sync();
    }, 5 * 60 * 1000);
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('online', onOnline);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('pagehide', onPageHide);
    };
  }, [engine]);

  const subscribe = useCallback((fn: () => void) => (engine ? engine.subscribe(fn) : noSubscribe()), [engine]);
  const snapshot = useSyncExternalStore(subscribe, () => (engine ? engine.snapshot() : EMPTY));
  const status = useSyncExternalStore(subscribe, () => engine?.status ?? IDLE);

  // Derlemeden önceki bir tarih de saatin geri kaldığını gösterir: internet yokken GitHub’a sorulamaz
  const wrongClock = !!status.wrongClock || Date.now() < __BUILT_AT__;

  const [data, problems] = useMemo((): [Derived | null, string[]] => {
    if (!ready) return [null, snapshot.problems];
    const future = new Set(wrongClock ? [] : futureEvents(snapshot.events));
    const events = future.size ? snapshot.events.filter((e) => !future.has(e)) : snapshot.events;
    const late = [...future].map((e) => `${e.device}: kaydın tarihi gelecekte (${e.ts.slice(0, 10)}), sayılmadı`);
    return [derive(snapshot.cards, events), late.length ? [...snapshot.problems, ...late] : snapshot.problems];
  }, [snapshot, ready, wrongClock]);

  // Bağlantı koptuysa ya da GitHub meşgulse kendiliğinden yeniden dene; aralık her seferinde uzar
  const failures = useRef(0);
  useEffect(() => {
    if (!engine) return;
    if (status.state === 'hazir') failures.current = 0;
    if (status.state !== 'cevrimdisi' && status.state !== 'gecici') return;
    const wait = Math.min(5 * 60_000, 20_000 * 2 ** failures.current);
    failures.current++;
    const t = setTimeout(() => {
      if (document.visibilityState === 'visible') void engine.sync();
    }, wait);
    return () => clearTimeout(t);
  }, [engine, status.state]);

  // Tarayıcı yer açmak için önbelleği ve bekleyen cevapları silmesin (Firefox bunu soru penceresiyle sorar)
  useEffect(() => {
    if (!engine || /firefox/i.test(navigator.userAgent)) return;
    void navigator.storage?.persist?.().catch(() => {});
  }, [engine]);

  // Depolama kapalıysa bekleyen cevaplar yalnızca bu sekmededir: kapatmadan önce tarayıcı sorsun
  const atRisk = !!status.noStorage && status.pending > 0;
  useEffect(() => {
    if (!atRisk) return;
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [atRisk]);

  // Art arda gelen kayıtlar birlikte gönderilir: 5 olunca hemen, değilse son kayıttan iki saniye sonra
  const pushTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(pushTimer.current), [engine]);
  const record = useCallback((e: EventInput) => {
    const engine = live.current;
    const saved = engine?.record(e);
    if (!engine || !saved) return;
    clearTimeout(pushTimer.current);
    if (engine.status.pending >= 5) void engine.push();
    else pushTimer.current = setTimeout(() => void engine.push(), PUSH_DELAY_MS);
    return saved;
  }, []);

  const [renewed, setRenewed] = useState<AppState['renewed']>(null);
  const setConn = useCallback(
    (c: Connection) => {
      const { stuck, pending } = live.current?.status ?? IDLE;
      if (stuck) setRenewed({ waiting: pending });
      saveConnection(c);
      change(c);
    },
    [change],
  );
  // Yenilendiği ana sayfada bir kez söylenir; oradan ayrılınca biter
  useEffect(() => {
    if (!renewed) return;
    const off = () => /^#\/?(bugun)?$/.test(window.location.hash) || setRenewed(null);
    window.addEventListener('hashchange', off);
    return () => window.removeEventListener('hashchange', off);
  }, [renewed]);

  const tick = useNow(60_000);
  // Yeni kayıt gelince saat de ilerler: az önce bilinemeyen kart ana sayfada hemen görünsün
  const now = useMemo(() => new Date(), [tick, data]);

  // Ana ekrana eklenen uygulamanın simgesinde sönen yıldız sayısı; cihazdan çıkılınca kalkar
  useEffect(() => {
    if (!('setAppBadge' in navigator) || (engine && !data)) return;
    const due = engine && data ? data.states.filter((s) => isDue(s, now)).length : 0;
    void (due > 0 ? navigator.setAppBadge(due) : navigator.clearAppBadge()).catch(() => {});
  }, [engine, data, now]);

  const value: AppState = {
    conn,
    setConn,
    engine,
    ready,
    loading: ready && snapshot.cards.length === 0 && status.state === 'senkron',
    status,
    data,
    problems,
    guides: snapshot.guides,
    record,
    sync: () => engine?.sync() ?? Promise.resolve(),
    now,
    wrongClock,
    renewed,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useApp(): AppState {
  const v = useContext(Ctx);
  if (!v) throw new Error('AppProvider eksik');
  return v;
}
