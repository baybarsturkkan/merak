import { lazy, Suspense, useEffect, useRef, type MouseEvent } from 'react';
import { AppProvider, useApp } from './app/context';
import { focusHeading, keepFocus } from './app/focus';
import { revisit, useRoute, type Route } from './app/router';
import { Bugun } from './pages/Bugun';
import { Calisma } from './pages/Calisma';
import { Okuma } from './pages/Okuma';
import { Rehber } from './pages/Rehber';
import { Istatistik } from './pages/Istatistik';
import { Kartlar } from './pages/Kartlar';
import { Ayarlar } from './pages/Ayarlar';
import { Dayanak } from './pages/Dayanak';
import { ErrorScreen } from './components/ErrorScreen';
import { Starfield } from './components/Starfield';
import { SyncBadge } from './components/SyncBadge';
import {
  IconBook,
  IconCards,
  IconChart,
  IconCompass,
  IconGear,
  IconGlobe,
  IconMore,
  IconPlay,
  IconSky,
  Logo,
} from './components/Icons';

// Küre ve oyunlar kendi parçalarında: gökyüzü ve çalışma hızlı açılsın
const Atlas = lazy(() => import('./pages/Atlas'));
const Oyun = lazy(() => import('./pages/Oyun'));

const NAV: Array<{ route: Route; label: string; Icon: typeof IconSky; hint?: string }> = [
  { route: 'bugun', label: 'Gökyüzü', Icon: IconSky },
  { route: 'atlas', label: 'Atlas', Icon: IconGlobe },
  { route: 'oyun', label: 'Oyun', Icon: IconPlay },
  { route: 'okuma', label: 'Okuma', Icon: IconBook },
];

/** Telefonda “Daha” altında, geniş ekranda üst satırda */
const MORE: typeof NAV = [
  { route: 'rehber', label: 'Rehber', Icon: IconCompass, hint: 'Alanlara göre seçilmiş kitap, podcast, belgesel' },
  { route: 'istatistik', label: 'İstatistik', Icon: IconChart, hint: 'Gerçekten ne kadar hatırlıyorsun' },
  { route: 'kartlar', label: 'Kartlar', Icon: IconCards, hint: 'Bütün kartlarda ara, askıdakileri geri al' },
  { route: 'ayarlar', label: 'Ayarlar', Icon: IconGear, hint: 'Telefonu bağla, hatırlatıcı kur, günlük hedefler' },
];

const TITLES = {
  ...Object.fromEntries([...NAV, ...MORE].map((n) => [n.route, n.label])),
  calis: 'Çalışma',
  dayanak: 'Bilimsel dayanak',
  daha: 'Daha',
} as Record<Route, string>;

function Daha() {
  return (
    <div className="page">
      <h1 className="sr-only">Daha</h1>
      <nav className="more" aria-label="Diğer bölümler">
        {MORE.map(({ route, label, Icon, hint }) => (
          <a key={route} href={`#/${route}`}>
            <Icon />
            <span>
              <strong>{label}</strong>
              <small>{hint}</small>
            </span>
          </a>
        ))}
      </nav>
    </div>
  );
}

function Shell() {
  const route = useRoute();
  const { engine } = useApp();

  useEffect(keepFocus, []);

  // Bölüm değişince sekme adı da odak da değişir: ekran okuyucu nereye gelindiğini söylesin
  const first = useRef(true);
  useEffect(() => {
    document.title = route === 'bugun' ? 'Merak' : `${TITLES[route]} – Merak`;
    // Çalışma ekranı odağı kendisi yönetir
    if (!first.current && route !== 'calis') focusHeading();
    first.current = false;
  }, [route]);

  if (!engine) {
    return (
      <div className="shell">
        <header className="topbar">
          <a className="brand" href="#/bugun">
            <Logo /> Merak
          </a>
        </header>
        {/* Kaynak sayfası veri istemez; cihazını bağlamamış ziyaretçi de okuyabilsin */}
        <main>{route === 'dayanak' ? <Dayanak /> : <Ayarlar welcome />}</main>
      </div>
    );
  }

  if (route === 'calis')
    return (
      <main>
        <Calisma />
      </main>
    );

  const link = (r: Route) => ({
    href: `#/${r}`,
    'aria-current': route === r ? ('page' as const) : undefined,
    // Yeni sekmede açma tuşlarına karışılmaz
    onClick: (e: MouseEvent) => {
      if (route === r && !e.ctrlKey && !e.metaKey && !e.shiftKey) revisit();
    },
  });

  return (
    <div className={`shell${route === 'bugun' ? ' full' : ''}`}>
      <button type="button" className="skip" onClick={focusHeading}>
        İçeriğe geç
      </button>
      <header className="topbar">
        <a className="brand" href="#/bugun">
          <Logo /> Merak
        </a>
        {/* Telefonda altta sabit, geniş ekranda başlık satırında */}
        <nav className="nav" aria-label="Bölümler">
          <div className="nav-inner">
            {NAV.map(({ route: r, label, Icon }) => (
              <a key={r} {...link(r)}>
                <Icon />
                {label}
              </a>
            ))}
            {MORE.map(({ route: r, label }) => (
              <a key={r} className="wide-only" {...link(r)}>
                {label}
              </a>
            ))}
            <a
              className="narrow-only"
              href="#/daha"
              aria-current={route === 'daha' || MORE.some((m) => m.route === route) ? 'page' : undefined}
            >
              <IconMore />
              Daha
            </a>
          </div>
        </nav>
        <SyncBadge />
      </header>
      <main>
        <Suspense fallback={<p className="muted page">Açılıyor…</p>}>
          {route === 'atlas' && <Atlas />}
          {route === 'oyun' && <Oyun />}
        </Suspense>
        {route === 'daha' && <Daha />}
        {route === 'bugun' && <Bugun />}
        {route === 'okuma' && <Okuma />}
        {route === 'rehber' && <Rehber />}
        {route === 'istatistik' && <Istatistik />}
        {route === 'kartlar' && <Kartlar />}
        {route === 'ayarlar' && <Ayarlar />}
        {route === 'dayanak' && <Dayanak />}
      </main>
    </div>
  );
}

export function App() {
  return (
    <ErrorScreen>
      <Starfield />
      <AppProvider>
        <Shell />
      </AppProvider>
    </ErrorScreen>
  );
}
