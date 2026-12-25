import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import '@fontsource-variable/hanken-grotesk/wght.css';
import '@fontsource-variable/alegreya/wght.css';
import './styles.css';

// Yeni sürüm yayınlanınca açık kalan sekmenin eski parçaları (Atlas, oyunlar) sunucudan kalkar: bir kez yenile
window.addEventListener('vite:preloadError', (e) => {
  // İnternet yokken inemeyen parça yenilemekle gelmez; açık ekran boşuna gitmesin
  if (!navigator.onLine) return;
  const key = 'merak.yenilendi';
  try {
    if (Date.now() - Number(sessionStorage.getItem(key)) < 60_000) return;
    sessionStorage.setItem(key, String(Date.now()));
  } catch {
    return;
  }
  e.preventDefault();
  window.location.reload();
});

// Yeni sürüm açılışta arka planda iner. Kullanıcı henüz bir şeye dokunmadıysa hemen ona geçilir;
// dokunduysa işi bölünmez, sonraki açılışta gelir.
if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
  let touched = false;
  const touch = () => (touched = true);
  window.addEventListener('pointerdown', touch, { once: true, capture: true });
  window.addEventListener('keydown', touch, { once: true, capture: true });
  window.addEventListener('click', touch, { once: true, capture: true });
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!touched && performance.now() < 20_000) window.location.reload();
  });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
