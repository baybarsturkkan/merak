import { useSyncExternalStore } from 'react';

export { useReducedMotion } from '../app/motion';

function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (fn) => {
      const m = window.matchMedia(query);
      m.addEventListener('change', fn);
      return () => m.removeEventListener('change', fn);
    },
    () => window.matchMedia(query).matches,
  );
}

/** Bilgisayar düzeni: gökyüzü ve küre bütün sahneyi doldurur. Yan çevrilmiş telefon geniş ama basıktır; styles.css ile aynı */
export const isWide = () => window.matchMedia('(min-width: 900px) and (min-height: 501px)').matches;

/** Telefon genişliği; styles.css’teki 639 piksel sınırıyla aynı */
export const useNarrow = () => useMedia('(max-width: 639px)');
