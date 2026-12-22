import { useSyncExternalStore } from 'react';

/** Görünüm: uzay herkes için varsayılan; güneşte ya da uzun okumada aydınlık seçilebilir */
export type Look = 'uzay' | 'gunduz' | 'cihaz';

const KEY = 'merak-gorunum';
const light = window.matchMedia('(prefers-color-scheme: light)');
const listeners = new Set<() => void>();

function read(): Look {
  try {
    const v = localStorage.getItem(KEY);
    return v === 'gunduz' || v === 'cihaz' ? v : 'uzay';
  } catch {
    return 'uzay';
  }
}

let look = read();

function apply() {
  const day = look === 'gunduz' || (look === 'cihaz' && light.matches);
  if (day) document.documentElement.dataset.theme = 'light';
  else delete document.documentElement.dataset.theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', day ? '#e9f0f4' : '#070813');
}

light.addEventListener('change', apply);
apply();

export function setLook(v: Look): void {
  look = v;
  try {
    localStorage.setItem(KEY, v);
  } catch {
    // Saklanamazsa bu oturumda yine de geçerli
  }
  apply();
  listeners.forEach((fn) => fn());
}

export const useLook = (): Look =>
  useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => look,
  );
