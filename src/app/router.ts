import { useEffect, useState } from 'react';

export const ROUTES = ['bugun', 'calis', 'atlas', 'oyun', 'okuma', 'rehber', 'istatistik', 'kartlar', 'ayarlar', 'dayanak', 'daha'] as const;
export type Route = (typeof ROUTES)[number];

const parts = () => window.location.hash.replace(/^#\/?/, '').split('/');

function parse(): Route {
  const h = parts()[0];
  return (ROUTES as readonly string[]).includes(h) ? (h as Route) : 'bugun';
}

/** Adresin ikinci parçası: #/calis/kisa → "kisa" */
export const routeDetail = (): string => parts()[1] ?? '';

export function go(r: Route, detail?: string): void {
  window.location.hash = detail ? `/${r}/${detail}` : `/${r}`;
}

/** Açık bölüme yeniden basıldı: bölüm baştan açılır (süren oyun bırakılır, sayfa başa döner) */
export function revisit(): void {
  window.dispatchEvent(new HashChangeEvent('hashchange'));
}

export function useRoute(): Route {
  const [route, setRoute] = useState<Route>(parse);
  useEffect(() => {
    const on = () => {
      setRoute(parse());
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return route;
}
