import { lazy, Suspense, useEffect, useState } from 'react';
import { useApp } from '../app/context';
import { setLook, useLook, type Look } from '../app/theme';
import { setStill, useStill } from '../app/motion';
import { go } from '../app/router';
import { moment, num, pct } from '../app/format';
import { SETTING_LIMITS, type Settings } from '../lib/schema';
import { isDue } from '../lib/srs';
import { DEFAULT_REPO, forgetDevice, guessDeviceName, type Connection } from '../store/config';
import { GithubStore } from '../store/github';
import type { SyncEngine, SyncState } from '../store/sync';
import { cleanRepo, isRepo, newTokenUrl } from '../lib/repo';
import { googleCalendarUrl, reminderIcs } from '../lib/reminder';
import type { PairPayload } from '../lib/pair';
import { readLocal, writeLocal } from '../app/local';
import { IconCheck, IconWarn } from '../components/Icons';
import { Page, Part } from '../components/Page';

const ShowPairing = lazy(() => import('../components/Pairing').then((m) => ({ default: m.ShowPairing })));
const ScanPairing = lazy(() => import('../components/Pairing').then((m) => ({ default: m.ScanPairing })));

/** iPhone ya da iPad’de, ana ekrandan değil Safari sekmesinden açılmış */
function inSafariTab(): boolean {
  const nav = navigator as Navigator & { standalone?: boolean };
  const apple = /iPhone|iPad|iPod/.test(nav.userAgent) || (/Macintosh/.test(nav.userAgent) && nav.maxTouchPoints > 1);
  return apple && !nav.standalone;
}

export function Ayarlar({ welcome = false }: { welcome?: boolean }) {
  const { status } = useApp();
  /** Bağlantı bozulduysa onu düzelten bölümler başa gelir; düzelince de sayfa açıkken yerlerinden oynamaz */
  const [broken, setBroken] = useState(false);
  if (status.stuck && !broken) setBroken(true);
  const connection = [<JoinPanel key="tara" renew={broken} />, <ConnectionPanel key="baglanti" renew={broken} />];
  const rest = [
    <PhonePanel key="telefon" />,
    <ReminderPanel key="hatirlatici" />,
    <StudySettings key="calisma" />,
    <LookPanel key="gorunum" />,
    <SyncPanel key="senkron" />,
  ];
  return (
    <Page
      title={welcome ? 'Merak’a hoş geldin' : 'Ayarlar'}
      lead={
        welcome && (
          <p className="lead">
            Kartların ve ilerlemen özel GitHub deponda durur. Başka bir cihazın bağlıysa ondaki karekodu tara; ilk cihazınsa
            bir kez token gir. Sonra bütün cihazların kendiliğinden eşitlenir.
          </p>
        )
      }
    >
      {welcome && inSafariTab() && (
        <div className="callout callout-warn">
          <IconWarn />
          <span>
            iPhone’da önce ana ekrana ekle (Paylaş, “Ana Ekrana Ekle”), sonra Merak’ı oradan açıp bağla. Safari uzun süre
            açmadığın sitelerin verisini siler; ana ekrandaki uygulamanın verisi ayrı durur ve kalır.
          </span>
        </div>
      )}
      {welcome ? connection : broken ? [...connection, ...rest] : [...rest, connection[1]]}
      <InstallPanel />
      <AboutPanel />
    </Page>
  );
}

/** Bağlanmadan önceki denetimler: eski depoda bekleyen cevaplar, yazma izni, herkese açık depo */
async function approve(next: { repo: string; token: string }, conn: Connection, engine: SyncEngine | null) {
  // Bekleyen cevaplar eski deponun kuyruğunda kalıp unutulmasın
  if (engine && next.repo.toLowerCase() !== conn.repo.toLowerCase()) {
    await engine.push();
    if (engine.status.pending > 0) {
      throw new Error(
        `${conn.repo} deposuna gönderilmemiş ${engine.status.pending} kayıt var. Depoyu değiştirmeden önce internete bağlanıp gönder.`,
      );
    }
  }
  const info = await new GithubStore(next).check();
  if (!info.canWrite) throw new Error('Token bu depoya yazamıyor. İzinlerde “Contents: Read and write” seç.');
  if (
    !info.private &&
    !confirm('Bu depo herkese açık: okumaların, cevapların ve notların internette herkese görünür. Yine de bağlansın mı?')
  ) {
    throw new Error('Bağlanmadı. Depoyu GitHub’da özel yap (Settings, en altta Change visibility), sonra yeniden dene.');
  }
  return info;
}

/** Yeni cihaz ya da token’ı eskimiş cihaz: karekodla bağlan */
function JoinPanel({ renew }: { renew: boolean }) {
  const { conn, setConn, engine } = useApp();
  const pair = async (p: PairPayload) => {
    const info = await approve(p, conn, engine);
    setConn({ ...p, branch: info.branch, device: conn.device || guessDeviceName(), useLocal: false });
    go('bugun');
  };
  return (
    <Part
      title={renew ? 'Başka cihazından yenile' : 'Başka cihazından bağla'}
      note={
        <p>
          {renew
            ? 'Token’ını başka bir cihazda yenilediysen orada Ayarlar’ı aç, “Karekod göster”e bas.'
            : 'Bağlı bilgisayarında Ayarlar’ı aç, “Karekod göster”e bas.'}
        </p>
      }
    >
      <Suspense fallback={null}>
        <ScanPairing onPaired={pair} />
      </Suspense>
    </Part>
  );
}

function PhonePanel() {
  const { conn } = useApp();
  return (
    <Part title="Başka cihaz bağla">
      {conn.token && !conn.useLocal ? (
        <>
          <p>Token kopyalamana gerek yok. Karekodu öbür cihazdaki Merak’la tara, sonra bu ekranda çıkan kodu yaz.</p>
          <Suspense fallback={null}>
            <ShowPairing conn={conn} />
          </Suspense>
        </>
      ) : (
        <p>
          Burada yerel veri klasörü kullanılıyor, taşınacak bir bağlantı yok. Karekod, token ile bağlı cihazlarda çıkar.
        </p>
      )}
    </Part>
  );
}

const TIME_KEY = 'merak.hatirlatma';

function ReminderPanel() {
  const [time, setTime] = useState(() => readLocal(TIME_KEY) ?? '20:30');
  const url = window.location.origin + window.location.pathname;
  const change = (t: string) => {
    if (!t) return;
    setTime(t);
    writeLocal(TIME_KEY, t);
  };
  const download = () => {
    const blob = new Blob([reminderIcs(time, url, new Date())], { type: 'text/calendar;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'merak-hatirlatici.ics';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  };
  return (
    <Part
      title="Günlük hatırlatıcı"
      note={<p>Takvimine her gün yinelenen kısa bir etkinlik ekler; bildirimi takvimin gönderir.</p>}
    >
      <label className="field" style={{ maxWidth: 180 }}>
        Saat
        <input type="time" value={time} onChange={(e) => change(e.target.value)} />
      </label>
      <div className="row">
        <button type="button" className="btn btn-primary" onClick={download}>
          Takvim dosyası indir
        </button>
        <a className="btn" href={googleCalendarUrl(time, url, new Date())} target="_blank" rel="noreferrer noopener">
          Google Takvim’de aç
        </a>
      </div>
      <p className="muted small">Dosya iPhone, Mac ve Outlook takvimlerinde açılır.</p>
    </Part>
  );
}

function ConnectionPanel({ renew }: { renew: boolean }) {
  const { conn, setConn, engine, status, now } = useApp();
  // Kayıtlı token ekrana konmaz: kutu boş kalırsa o kullanılır
  const [form, setForm] = useState<Connection>({
    ...conn,
    token: '',
    repo: conn.repo || DEFAULT_REPO,
    device: conn.device || guessDeviceName(),
  });
  const [showToken, setShowToken] = useState(false);
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const set = (p: Partial<Connection>) => setForm((f) => ({ ...f, ...p }));
  const dev = import.meta.env.DEV;

  const connect = async () => {
    if (checking) return;
    setResult(null);
    const token = form.token.trim() || conn.token;
    const repo = cleanRepo(form.repo);
    if (dev && form.useLocal) {
      setConn({ ...form, token });
      setResult({ ok: true, text: 'Yerel veri klasörü kullanılıyor.' });
      return;
    }
    if (!isRepo(repo) || !token) {
      setResult({
        ok: false,
        text: isRepo(repo) ? 'Token’ı yapıştır. Nasıl oluşturulacağı aşağıda yazıyor.' : 'Depo adı “kullanıcı/depo” biçiminde olmalı.',
      });
      return;
    }
    setChecking(true);
    try {
      const info = await approve({ repo, token }, conn, engine);
      setConn({ ...form, repo, token, branch: info.branch, useLocal: false });
      set({ repo, token: '' });
      setResult({ ok: true, text: `Bağlandı: ${repo}.` });
      setTimeout(() => go('bugun'), 700);
    } catch (e) {
      setResult({ ok: false, text: (e as Error).message });
    } finally {
      setChecking(false);
    }
  };

  return (
    <Part title="Bağlantı" note={engine && !status.stuck ? <p className="good">Bu cihaz bağlı.</p> : undefined}>
      {status.stuck && (
        <div className="callout callout-warn" role="status">
          <IconWarn />
          <span>
            <strong>{status.stuck}</strong> Token’ın süresi dolduysa aşağıdaki adımlarla yenisini oluştur, yapıştır ve
            Kaydet’e bas.{' '}
            {status.noStorage
              ? 'Bu tarayıcı veri saklayamıyor: cevapların yalnızca bu sekmede duruyor, bitmeden sekmeyi kapatma.'
              : `${status.pending > 0 ? `Bekleyen ${status.pending} kayıt` : 'Cevapların'} bu cihazda durur, kaybolmaz.`}
          </span>
        </div>
      )}

      {dev && (
        <label className="checkbox">
          <input type="checkbox" checked={!!form.useLocal} onChange={(e) => set({ useLocal: e.target.checked })} />
          Yerel <code>veri/</code> klasörünü kullan (yalnızca geliştirme)
        </label>
      )}

      {!(dev && form.useLocal) && (
        <>
          <label className="field">
            Veri deposu
            <span className="hint">kullanıcı/depo</span>
            <input type="text" value={form.repo} onChange={(e) => set({ repo: e.target.value })} autoCapitalize="off" spellCheck={false} />
          </label>
          <label className="field">
            Token
            <span className="hint">Yalnızca bu tarayıcıda saklanır ve yalnızca api.github.com’a gönderilir.</span>
            <div className="row" style={{ flexWrap: 'nowrap' }}>
              <input
                type={showToken ? 'text' : 'password'}
                value={form.token}
                onChange={(e) => set({ token: e.target.value })}
                autoComplete="off"
                autoCapitalize="off"
                spellCheck={false}
                placeholder={conn.token ? 'Kayıtlı. Değiştirmek için yenisini yapıştır' : 'github_pat_…'}
              />
              <button type="button" className="btn btn-sm" onClick={() => setShowToken((s) => !s)}>
                {showToken ? 'Gizle' : 'Göster'}
              </button>
            </div>
          </label>
        </>
      )}
      <label className="field">
        Bu cihazın adı
        <span className="hint">Kayıt dosyasının adında kullanılır (ör. telefon, laptop).</span>
        <input type="text" value={form.device} onChange={(e) => set({ device: e.target.value })} />
      </label>

      <div className="row">
        <button type="button" className="btn btn-primary" onClick={connect} aria-disabled={checking}>
          {checking ? 'Kontrol ediliyor…' : engine ? 'Kaydet' : 'Bağlan'}
        </button>
      </div>

      <Outcome result={result} />

      {!(dev && form.useLocal) && (
        <details open={renew || undefined}>
          <summary style={{ cursor: 'pointer', fontWeight: 600 }}>Token nasıl oluşturulur? (1 dakika)</summary>
          <ol className="steps" style={{ marginTop: 10 }}>
            <li>
              GitHub’da{' '}
              <a href={newTokenUrl(now)} target="_blank" rel="noreferrer noopener">
                yeni token sayfasını
              </a>{' '}
              aç. Ad, bir yıllık süre ve gereken izin dolu gelir.
            </li>
            <li>
              <strong>Repository access:</strong> “Only select repositories”i seç, listeden{' '}
              <code>{cleanRepo(form.repo) || DEFAULT_REPO}</code> deposunu işaretle.
            </li>
            <li>
              <strong>Permissions:</strong> “Contents” satırında “Read and write” yazmalı. Başka izin gerekmez.
            </li>
            <li>
              “Generate token”a bas, çıkan <code>github_pat_…</code> değerini kopyalayıp yukarıya yapıştır.
            </li>
            <li>
              Öbür cihazlarını karekodla bağla. Bir yıl dolunca aynı adımlarla yenilersin; cihaz kaybolursa token’ı GitHub’dan
              sil.
            </li>
          </ol>
        </details>
      )}
    </Part>
  );
}

interface Result {
  ok: boolean;
  text: string;
}

/** Bir düğmenin sonucu. Bölge boşken de sayfada durur: ekran okuyucu yalnızca var olan bölgedeki değişikliği söyler */
function Outcome({ result }: { result: Result | null }) {
  return (
    <div role="status">
      {result && (
        <div className={`callout ${result.ok ? 'callout-good' : 'callout-warn'}`}>
          {result.ok ? <IconCheck /> : <IconWarn />}
          <span>{result.text}</span>
        </div>
      )}
    </div>
  );
}

const LOOKS: Array<{ v: Look; label: string }> = [
  { v: 'uzay', label: 'Uzay' },
  { v: 'gunduz', label: 'Gündüz' },
  { v: 'cihaz', label: 'Cihaza göre' },
];

function LookPanel() {
  const look = useLook();
  const still = useStill();
  return (
    <Part
      title="Görünüm"
      note={<p>Küçük yazı açık zeminde daha kolay okunur. Güneşte ya da uzun okurken Gündüz’ü seç; gökyüzü yine uzayda kalır.</p>}
    >
      <div className="row" role="group" aria-label="Görünüm">
        {LOOKS.map(({ v, label }) => (
          <button key={v} type="button" className="toggle" aria-pressed={look === v} onClick={() => setLook(v)}>
            {label}
          </button>
        ))}
      </div>
      <div className="row" role="group" aria-label="Hareket">
        <button type="button" className="toggle" aria-pressed={!still} onClick={() => setStill(false)}>
          Hareket cihaza göre
        </button>
        <button type="button" className="toggle" aria-pressed={still} onClick={() => setStill(true)}>
          Hareketi durdur
        </button>
      </div>
      <p className="muted small">Yalnızca bu cihazda geçerlidir.</p>
    </Part>
  );
}

/** Hedef oranın iş yüküne etkisi: 237 kartla bir yıllık çalışmanın benzetiminden, %90’a göre */
const LOAD: Record<number, string> = {
  0.85: 'yaklaşık %20 daha az tekrar',
  0.88: 'yaklaşık %10 daha az tekrar',
  0.9: 'önerilen',
  0.92: 'yaklaşık %15 daha çok tekrar',
  0.95: 'yaklaşık %60 daha çok tekrar',
};

function StudySettings() {
  const { data, record, now } = useApp();
  /** Hedef değişmeden önceki durum: sonucu hemen karşılaştırılsın */
  const [before, setBefore] = useState<{ retention: number; due: number } | null>(null);
  if (!data) return null;
  const s = data.settings;
  const due = data.states.filter((c) => isDue(c, now)).length;
  /** Geçerli değeri kaydeder ve kutuda gösterilmesi gereken değeri döner. */
  const change = (key: keyof Settings, value: number): number => {
    const [lo, hi] = SETTING_LIMITS[key];
    if (!Number.isFinite(value)) return s[key];
    const v = Math.min(hi, Math.max(lo, value));
    if (v !== s[key]) record({ type: 'ayar', key, value: v });
    return v;
  };
  return (
    <Part
      title="Çalışma"
      note={<p>Bütün cihazlarında geçerlidir.</p>}
    >
      <label className="field">
        Hedef hatırlama oranı
        <span className="hint">
          Kart, hatırlama olasılığın bu değere inince gelir. Yükselttikçe tekrar sayısı, kazandırdığından hızlı artar.
        </span>
        <select
          value={s.retention}
          onChange={(e) => {
            setBefore({ retention: s.retention, due });
            change('retention', Number(e.target.value));
          }}
        >
          {[0.85, 0.88, 0.9, 0.92, 0.95].map((v) => (
            <option key={v} value={v}>
              {pct(v)}, {LOAD[v]}
            </option>
          ))}
        </select>
      </label>
      <p className="muted small" role="status">
        Bu hedefle şu an {num(due)} kartın tekrar vakti gelmiş
        {before && before.retention !== s.retention && `; ${pct(before.retention)} ile ${num(before.due)} karttı`}.
      </p>
      <div className="grid-2">
        <Count label="Günlük yeni kart" value={s.newPerDay} max={50} onChange={(v) => change('newPerDay', v)} />
        <Count
          label="Haftalık okuma hedefi"
          value={s.weeklyReadingGoal}
          max={30}
          onChange={(v) => change('weeklyReadingGoal', v)}
        />
      </div>
    </Part>
  );
}

/** Sayı kutusu: Enter’da ya da kutudan çıkınca kaydeder, kutuda kaydedilen değer kalır */
function Count({ label, value, max, onChange }: { label: string; value: number; max: number; onChange: (v: number) => number }) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  // Boş kutu 0 sayılmasın: Number('') === 0. Boş ya da sayı değilse eski değere döner
  const save = () => setText(String(onChange(text.trim() === '' ? NaN : Math.round(Number(text)))));
  return (
    <label className="field">
      {label}
      <input
        type="number"
        min={0}
        max={max}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => e.key === 'Enter' && save()}
      />
    </label>
  );
}

const STATE_LABEL: Record<SyncState, string> = {
  hazir: 'Hazır',
  senkron: 'Senkronize ediliyor…',
  cevrimdisi: 'Çevrimdışı',
  gecici: 'Yeniden denenecek',
  hata: 'Hata',
};

function SyncPanel() {
  const { status, engine, conn, sync, now } = useApp();
  const last = status.lastSync ?? status.previousSync;
  const [result, setResult] = useState<Result | null>(null);
  const [leaving, setLeaving] = useState(false);
  if (!engine) return null;

  const run = async (job: () => Promise<void>, done: string) => {
    setResult(null);
    try {
      await job();
      const { state, message } = engine.status;
      setResult(state === 'hazir' ? { ok: true, text: done } : { ok: false, text: message ?? STATE_LABEL[state] });
    } catch {
      setResult({ ok: false, text: 'Depoya ulaşılamadı, hiçbir şey silinmedi. Bağlantı gelince yeniden dene.' });
    }
  };

  const leave = async () => {
    if (leaving) return;
    setLeaving(true);
    await engine.push().catch(() => {});
    const n = engine.status.pending;
    const ok = confirm(
      n > 0
        ? `${n} kayıt henüz GitHub’a gitmedi; şimdi çıkarsan kaybolur. Yine de çıkılsın mı?`
        : 'Token, kartlar ve kayıtlar bu tarayıcıdan silinsin mi? GitHub’dakiler durur, yeniden bağlanınca geri gelir.',
    );
    if (!ok) return setLeaving(false);
    engine.stop();
    await forgetDevice();
    window.location.hash = '';
    window.location.reload();
  };
  return (
    <Part
      title="Senkron"
    >
      <dl className="kv">
        <dt>Kaynak</dt>
        <dd>{engine && conn.useLocal && import.meta.env.DEV ? 'yerel veri/ klasörü' : conn.repo}</dd>
        <dt>Cihaz</dt>
        <dd>
          <code>{engine.device}</code>
        </dd>
        <dt>Durum</dt>
        <dd>{status.message ?? STATE_LABEL[status.state]}</dd>
        <dt>Bekleyen</dt>
        <dd>{status.pending} olay</dd>
        <dt>Son senkron</dt>
        <dd>{last ? moment(last, now) : 'henüz yok'}</dd>
      </dl>
      <div className="row">
        <button type="button" className="btn btn-sm" onClick={() => void run(sync, 'Her şey eşit.')}>
          Şimdi senkronize et
        </button>
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={() => void run(() => engine.redownload(), 'Kartlar ve kayıtlar yeniden indi.')}
        >
          Hepsini yeniden indir
        </button>
        {conn.token && !conn.useLocal && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={leave} aria-disabled={leaving}>
            Bu cihazdan çık
          </button>
        )}
      </div>
      <Outcome result={result} />
    </Part>
  );
}

function InstallPanel() {
  return (
    <Part
      title="Telefona ekle"
      note={<p>Uygulama çevrimdışı da açılır; yaptığın tekrarlar bağlantı gelince gönderilir.</p>}
    >
      <ul className="plain">
        <li>
          <strong>iPhone (Safari):</strong> Paylaş düğmesine bas, “Ana Ekrana Ekle”yi seç. Bağlantıyı ana ekrandan
          açınca kur: verisi Safari’dekinden ayrıdır, Safari’ninki ise uzun süre açmazsan silinir.
        </li>
        <li>
          <strong>Android (Chrome):</strong> ⋮ menüsünü aç, “Uygulamayı yükle” ya da “Ana ekrana ekle”yi seç.
        </li>
      </ul>
    </Part>
  );
}

function AboutPanel() {
  return (
    <Part
      title="Hakkında"
    >
      <p>
        Merak, öğrenme araştırmalarına dayanır. <a href="#/dayanak">Bilimsel dayanak</a> sayfası her kuralın kaynağını,
        kanıtının gücünü ve sınırını yazar. Kartların ve kayıtların özel GitHub deponda
        düz dosyalar olarak durur. Görseller Wikimedia Commons’tan, kıyı çizgileri Natural Earth’ten gelir.
      </p>
    </Part>
  );
}
