import { lazy, Suspense } from 'react';
import { AppProvider, useApp } from './app/context';
import { useRoute, type Route } from './app/router';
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

function Daha() {
  return (
    <div className="page">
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

  if (!engine) {
    return (
      <div className="shell">
        <header className="topbar">
          <a className="brand" href="#/bugun">
            <Logo /> Merak
          </a>
        </header>
        {/* Kaynak sayfası veri istemez; cihazını bağlamamış ziyaretçi de okuyabilsin */}
        {route === 'dayanak' ? <Dayanak /> : <Ayarlar welcome />}
      </div>
    );
  }

  if (route === 'calis') return <Calisma />;

  return (
    <div className={`shell${route === 'bugun' ? ' full' : ''}`}>
      <header className="topbar">
        <a className="brand" href="#/bugun">
          <Logo /> Merak
        </a>
        {/* Telefonda altta sabit, geniş ekranda başlık satırında */}
        <nav className="nav" aria-label="Bölümler">
          <div className="nav-inner">
            {NAV.map(({ route: r, label, Icon }) => (
              <a key={r} href={`#/${r}`} aria-current={route === r ? 'page' : undefined}>
                <Icon />
                {label}
              </a>
            ))}
            {MORE.map(({ route: r, label }) => (
              <a key={r} className="wide-only" href={`#/${r}`} aria-current={route === r ? 'page' : undefined}>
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
