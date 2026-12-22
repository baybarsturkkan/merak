import { lazy, Suspense, useState } from 'react';
import { useApp } from '../app/context';
import { setLook, useLook, type Look } from '../app/theme';
import { go } from '../app/router';
import { pct } from '../app/format';
import { SETTING_LIMITS, type Settings } from '../lib/schema';
import { DEFAULT_REPO, guessDeviceName, type Connection } from '../store/config';
import { GithubStore } from '../store/github';
import type { SyncState } from '../store/sync';
import { googleCalendarUrl, reminderIcs } from '../lib/reminder';
import type { PairPayload } from '../lib/pair';
import { IconCheck, IconWarn } from '../components/Icons';
import { Page, Part } from '../components/Page';

const ShowPairing = lazy(() => import('../components/Pairing').then((m) => ({ default: m.ShowPairing })));
const ScanPairing = lazy(() => import('../components/Pairing').then((m) => ({ default: m.ScanPairing })));

export function Ayarlar({ welcome = false }: { welcome?: boolean }) {
  const { engine } = useApp();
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
      {welcome && <JoinPanel />}
      {engine && !welcome && (
        <>
          <PhonePanel />
          <ReminderPanel />
          <StudySettings />
          <LookPanel />
          <SyncPanel />
        </>
      )}
      <ConnectionPanel />
      <InstallPanel />
      <AboutPanel />
    </Page>
  );
}

/** Yeni cihaz: karekodla bağlan */
function JoinPanel() {
  const { setConn } = useApp();
  const pair = async (p: PairPayload) => {
    const info = await new GithubStore({ repo: p.repo, token: p.token }).check();
    if (!info.canWrite) throw new Error('Token bu depoya yazamıyor. Bilgisayarda yeni bir token gir.');
    setConn({ ...p, branch: info.branch, device: guessDeviceName(), useLocal: false });
    go('bugun');
  };
  return (
    <Part
      title="Başka cihazından bağla"
      note={<p>Bağlı bilgisayarında Ayarlar’ı aç, “Karekod göster”e bas.</p>}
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
    <Part
      title="Telefonunu bağla"
    >
      {conn.token && !conn.useLocal ? (
        <>
          <p>Token kopyalamana gerek yok. Karekodu telefondaki Merak’la tara, yanındaki kodu yaz.</p>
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
  const [time, setTime] = useState(() => localStorage.getItem(TIME_KEY) ?? '20:30');
  const url = window.location.origin + window.location.pathname;
  const change = (t: string) => {
    if (!t) return;
    setTime(t);
    localStorage.setItem(TIME_KEY, t);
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

function ConnectionPanel() {
  const { conn, setConn, engine } = useApp();
  const [form, setForm] = useState<Connection>({
    ...conn,
    repo: conn.repo || DEFAULT_REPO,
    device: conn.device || guessDeviceName(),
  });
  const [showToken, setShowToken] = useState(false);
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const set = (p: Partial<Connection>) => setForm((f) => ({ ...f, ...p }));
  const dev = import.meta.env.DEV;

  const connect = async () => {
    setResult(null);
    if (dev && form.useLocal) {
      setConn({ ...form });
      setResult({ ok: true, text: 'Yerel veri klasörü kullanılıyor.' });
      return;
    }
    if (!form.repo.includes('/') || !form.token.trim()) {
      setResult({ ok: false, text: 'Depo adı “kullanıcı/depo” biçiminde olmalı ve token boş olamaz.' });
      return;
    }
    setChecking(true);
    try {
      const store = new GithubStore({ repo: form.repo.trim(), token: form.token.trim() });
      const info = await store.check();
      if (!info.canWrite) throw new Error('Token bu depoya yazamıyor. İzinlerde “Contents: Read and write” seç.');
      const next = { ...form, repo: form.repo.trim(), token: form.token.trim(), branch: info.branch, useLocal: false };
      setConn(next);
      setResult({
        ok: true,
        text: `Bağlandı: ${next.repo} (${info.private ? 'özel' : 'herkese açık!'} depo, dal: ${info.branch}).`,
      });
      setTimeout(() => go('bugun'), 700);
    } catch (e) {
      setResult({ ok: false, text: (e as Error).message });
    } finally {
      setChecking(false);
    }
  };

  return (
    <Part title="Bağlantı" note={engine ? <p className="good">Bu cihaz bağlı.</p> : undefined}>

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
                placeholder="github_pat_…"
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
        <button type="button" className="btn btn-primary" onClick={connect} disabled={checking}>
          {checking ? 'Kontrol ediliyor…' : engine ? 'Kaydet' : 'Bağlan'}
        </button>
      </div>

      {result && (
        <div className={`callout ${result.ok ? 'callout-good' : 'callout-warn'}`} role="status">
          {result.ok ? <IconCheck /> : <IconWarn />}
          <span>{result.text}</span>
        </div>
      )}

      {!(dev && form.useLocal) && (
        <details>
          <summary style={{ cursor: 'pointer', fontWeight: 600 }}>Token nasıl oluşturulur? (bir kez, 2 dakika)</summary>
          <ol className="steps" style={{ marginTop: 10 }}>
            <li>
              GitHub’da{' '}
              <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noreferrer noopener">
                yeni fine-grained token
              </a>{' '}
              sayfasını aç.
            </li>
            <li>
              <strong>Token name:</strong> “Merak”. <strong>Expiration:</strong> istediğin süre (dolunca burada yenilersin).
            </li>
            <li>
              <strong>Repository access:</strong> “Only select repositories” → <code>{form.repo || DEFAULT_REPO}</code>.
            </li>
            <li>
              <strong>Permissions → Repository permissions → Contents:</strong> “Read and write”. Başka izin gerekmez.
            </li>
            <li>“Generate token”a bas, çıkan <code>github_pat_…</code> değerini kopyalayıp yukarıya yapıştır.</li>
            <li>Diğer cihazlarını sonra karekodla bağlarsın. Cihaz kaybolursa token’ı GitHub’dan sil.</li>
          </ol>
        </details>
      )}
    </Part>
  );
}

const LOOKS: Array<{ v: Look; label: string }> = [
  { v: 'uzay', label: 'Uzay' },
  { v: 'gunduz', label: 'Gündüz' },
  { v: 'cihaz', label: 'Cihaza göre' },
];

function LookPanel() {
  const look = useLook();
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
  0.95: 'yaklaşık %55 daha çok tekrar',
};

function StudySettings() {
  const { data, record } = useApp();
  if (!data) return null;
  const s = data.settings;
  /** Geçerli değeri kaydeder ve kutuda gösterilmesi gereken değeri döner. */
  const change = (key: keyof Settings, value: number): number => {
    const [lo, hi] = SETTING_LIMITS[key];
    if (!Number.isFinite(value)) return s[key];
    const v = Math.min(hi, Math.max(lo, value));
    if (v !== s[key]) record({ type: 'ayar', key, value: v });
    return v;
  };
  // Boş kutu 0 sayılmasın: Number('') === 0. Boş ya da sayı değilse eski değere dön.
  const changeInt = (key: 'newPerDay' | 'weeklyReadingGoal', input: HTMLInputElement) => {
    const raw = input.value.trim();
    input.value = String(change(key, raw === '' ? NaN : Math.round(Number(raw))));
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
        <select value={s.retention} onChange={(e) => change('retention', Number(e.target.value))}>
          {[0.85, 0.88, 0.9, 0.92, 0.95].map((v) => (
            <option key={v} value={v}>
              {pct(v)}, {LOAD[v]}
            </option>
          ))}
        </select>
      </label>
      <div className="grid-2">
        <label className="field">
          Günlük yeni kart
          <input
            type="number"
            min={0}
            max={50}
            key={s.newPerDay}
            defaultValue={s.newPerDay}
            onBlur={(e) => changeInt('newPerDay', e.currentTarget)}
          />
        </label>
        <label className="field">
          Haftalık okuma hedefi
          <input
            type="number"
            min={0}
            max={30}
            key={s.weeklyReadingGoal}
            defaultValue={s.weeklyReadingGoal}
            onBlur={(e) => changeInt('weeklyReadingGoal', e.currentTarget)}
          />
        </label>
      </div>
    </Part>
  );
}

const STATE_LABEL: Record<SyncState, string> = {
  hazir: 'Hazır',
  senkron: 'Senkronize ediliyor…',
  cevrimdisi: 'Çevrimdışı',
  hata: 'Hata',
};

function SyncPanel() {
  const { status, engine, sync, conn } = useApp();
  const [error, setError] = useState<string | null>(null);
  if (!engine) return null;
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
        <dd>{status.lastSync ? new Date(status.lastSync).toLocaleString('tr-TR') : '—'}</dd>
      </dl>
      <div className="row">
        <button type="button" className="btn btn-sm" onClick={() => void sync()}>
          Şimdi senkronize et
        </button>
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={async () => {
            setError(null);
            try {
              await engine.clearCache();
              await sync();
            } catch {
              setError('Depoya ulaşılamadı, önbellek silinmedi. Bağlantı gelince yeniden dene.');
            }
          }}
        >
          Önbelleği silip yeniden indir
        </button>
      </div>
      {error && (
        <div className="callout callout-warn" role="alert">
          <IconWarn />
          <span>{error}</span>
        </div>
      )}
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
          <strong>iPhone (Safari):</strong> Paylaş düğmesine bas, “Ana Ekrana Ekle”yi seç.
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
        Merak, “Genel Kültürü Artırmak: Bilimsel Bulgular” belgesindeki bulgulara dayanır: hatırlama pratiği, aralıklı tekrar
        (FSRS), ön test, aşırı düzeltme, merak, karma çalışma ve okuma günlüğü. Kartların ve kayıtların özel GitHub deponda
        düz dosyalar olarak durur. Görseller Wikimedia Commons’tan, kıyı çizgileri Natural Earth’ten gelir.
      </p>
    </Part>
  );
}
