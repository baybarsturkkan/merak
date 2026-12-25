import { useApp } from '../app/context';
import { go } from '../app/router';

/** Bu cihazda hiç kart yok: nedenini ve ne yapılacağını söyler */
export function NoCards() {
  const { status, sync } = useApp();
  const waiting = status.state === 'cevrimdisi' || status.state === 'gecici';
  return (
    <div className="page">
      <div className="study-card empty">
        <h1>{waiting ? 'Kartların henüz bu cihaza inmedi' : status.state === 'hata' ? 'Kartların alınamadı' : 'Deponda henüz kart yok'}</h1>
        <p>
          {waiting
            ? 'Bir kez internete bağlanman yeter; sonra çevrimdışı da açılır.'
            : status.state === 'hata'
              ? status.message
              : 'Bilgisayarda Claude Code’a /kart-ekle yaz; kartlar bir sonraki eşitlemede gelir.'}
        </p>
        <div className="row" style={{ justifyContent: 'center' }}>
          <button type="button" className="btn btn-primary" onClick={() => void sync()}>
            Yeniden dene
          </button>
          <button type="button" className="btn" onClick={() => go('ayarlar')}>
            Ayarlar
          </button>
        </div>
      </div>
    </div>
  );
}
