import { useSyncExternalStore } from 'react';
import { readLocal, writeLocal } from './local';

/**
 * Hareket: varsayılanı cihazın kendi ayarı belirler. Ayarlar’dan durdurulursa gökyüzü dönmez, küre uçmaz,
 * geçişler beklemez. styles.css’teki karşılığı `:root[data-motion='az']`.
 */
const KEY = 'merak-hareket';
const device = window.matchMedia('(prefers-reduced-motion: reduce)');
const listeners = new Set<() => void>();
let still = readLocal(KEY) === 'az';

function apply() {
  if (still) document.documentElement.dataset.motion = 'az';
  else delete document.documentElement.dataset.motion;
  listeners.forEach((fn) => fn());
}

device.addEventListener('change', apply);
apply();

export function setStill(v: boolean): void {
  still = v;
  writeLocal(KEY, v ? 'az' : 'cihaz');
  apply();
}

const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

/** Hareket istenmiyor: ya cihaz ya da uygulama ayarı böyle */
export const isCalm = () => still || device.matches;
export const useReducedMotion = () => useSyncExternalStore(subscribe, isCalm);
/** Uygulamadaki seçim */
export const useStill = () => useSyncExternalStore(subscribe, () => still);
