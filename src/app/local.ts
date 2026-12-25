/** Cihaza özel küçük tercihler. Gizli sekmede ya da depolama kapalıyken uygulama yine çalışsın. */
export function readLocal(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeLocal(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* saklanamadı: bu oturum için yine geçerli */
  }
}
