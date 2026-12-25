import { useApp } from '../app/context';
import { moment } from '../app/format';
import { go } from '../app/router';

const LABEL = {
  hazir: 'Senkron',
  senkron: 'Senkronize ediliyor',
  cevrimdisi: 'Çevrimdışı',
  gecici: 'Sonra denenecek',
  hata: 'Senkron hatası',
} as const;

export function SyncBadge() {
  const { status, engine, conn, now } = useApp();
  if (!engine) return null;
  const local = engine && conn.useLocal && import.meta.env.DEV;
  let text: string = LABEL[status.state];
  if (status.state === 'hazir' && status.pending > 0) text = `${status.pending} bekleyen`;
  if (local && status.state === 'hazir') text = 'Yerel veri';
  const last = status.lastSync ?? status.previousSync;
  const info = status.message ?? (last ? `Son senkron: ${moment(last, now)}` : '');
  const action = status.state === 'hata' ? 'Ayarlar’a gitmek için tıkla' : 'Şimdi senkronize etmek için tıkla';
  const title = info ? `${info.replace(/\.$/, '')}. ${action}` : action;
  return (
    <button
      type="button"
      className="sync"
      data-state={status.state}
      title={title}
      onClick={() => (status.state === 'hata' ? go('ayarlar') : void engine.sync())}
    >
      <span className="dot" aria-hidden />
      {text}
    </button>
  );
}
