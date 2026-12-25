import { useApp } from '../app/context';
import { IconCheck, IconWarn } from './Icons';

/** Kullanıcıyı bekleyen eşitleme sorunu (süresi dolan token gibi): ne oldu, cevaplar nerede, ne yapmalı */
export function SyncTrouble() {
  const { status, renewed } = useApp();
  if (!status.stuck) {
    if (!renewed) return null;
    const sent = status.state === 'hazir' && status.pending === 0;
    return (
      <div className="callout callout-good" role="status">
        <IconCheck />
        <span>
          Bağlantı yenilendi
          {renewed.waiting > 0 ? (sent ? `, bekleyen ${renewed.waiting} kayıt gönderildi.` : ', bekleyen kayıtlar gönderiliyor.') : '.'}
        </span>
      </div>
    );
  }
  return (
    <div className="callout callout-warn" role="status">
      <IconWarn />
      <span>
        <strong>{status.stuck}</strong>{' '}
        {status.noStorage
          ? `Bu tarayıcı veri saklayamıyor: ${status.pending > 0 ? `${status.pending} kayıt yalnızca bu sekmede duruyor` : 'cevapların yalnızca bu sekmede birikir'}, sekmeyi kapatmadan düzelt. `
          : status.pending > 0
            ? `${status.pending} kayıt bu cihazda bekliyor, kaybolmaz. `
            : 'Çalışmaya devam edebilirsin, cevapların bu cihazda birikir. '}
        <a href="#/ayarlar">Bağlantıyı yenile</a>
      </span>
    </div>
  );
}
