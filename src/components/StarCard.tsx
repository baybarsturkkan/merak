import { useEffect, useRef, useState } from 'react';
import { bringIntoView } from '../app/focus';
import { dueLabel, pct } from '../app/format';
import { whenText } from '../lib/atlas';
import { normalize } from '../lib/match';
import { DOMAIN_LABELS } from '../lib/schema';
import type { CardState } from '../lib/state';
import { IconX } from './Icons';
import { AxisStar, RecallAxis } from './Plots';

/**
 * Seçilen yıldızın künyesi. Gökyüzünde önce yalnızca sorudur: ad, yıl ve yer çoğu kartta cevabın kendisidir,
 * görüp “biliyordum” demek hatırlamak değildir. Yanmamış yıldızda cevap hiç gösterilmez.
 */
export function StarCard({
  state,
  recall,
  target,
  due,
  now,
  big = false,
  named = false,
  onClose,
}: {
  state: CardState;
  recall: number;
  /** Tekrar çizgisi: ayarlardaki hedef hatırlama oranı */
  target: number;
  due: boolean;
  now: Date;
  /** Zaman yolculuğu: görsel öne çıkar, soru yerine bilginin kendisi anlatılır */
  big?: boolean;
  /** Atlas: adı, yılı ve yeri haritada zaten yazar */
  named?: boolean;
  onClose: () => void;
}) {
  const { card, isNew } = state;
  const [open, setOpen] = useState<string | null>(null);
  const shown = open === card.id;
  const told = !isNew && (big || named || shown);
  /** Ad cevabı zaten söylüyorsa (“Sputnik 1’in fırlatılışı”) soru sorulmaz, nedeni anlatılır */
  const given = big || (named && normalize(card.label ?? '').includes(normalize(card.answer)));
  const box = useRef<HTMLElement>(null);
  // Telefonda künye gökyüzünün altındadır; yıldıza dokununca ekranın dışında kalmasın
  useEffect(() => {
    if (!big) bringIntoView(box.current);
  }, [big, card.id, shown]);
  return (
    <article
      ref={box}
      className={`star-card d-${card.domain}${big ? ' big' : ''}`}
      aria-live="polite"
      onKeyDown={(e) => e.key === 'Escape' && onClose()}
    >
      {!isNew && card.image && (
        <img key={card.id} src={card.image.src} alt="" crossOrigin="anonymous" referrerPolicy="no-referrer" />
      )}
      <div className="star-body" key={big ? `${card.id}+` : 'yazi'}>
        <p className="star-domain">
          <span className="dot" /> {DOMAIN_LABELS[card.domain]}
          {told && card.when && `, ${whenText(card.when)}`}
          {told && card.where && `, ${card.where.name}`}
        </p>
        {isNew ? (
          <h2>Bu yıldız henüz doğmadı</h2>
        ) : (
          <h2 className={told ? undefined : 'ask'}>{told ? (card.label ?? card.question) : card.question}</h2>
        )}
        {(isNew || told) && <p>{given && !isNew ? card.why : card.question}</p>}
        {isNew ? (
          <p className="muted small">Şimdilik toz kuşağında. Çalışırken karşına çıkınca doğacak.</p>
        ) : given ? null : shown ? (
          <p>
            <strong>{card.answer}</strong>
          </p>
        ) : (
          <button type="button" className="link-btn" onClick={() => setOpen(card.id)}>
            Cevabı göster
          </button>
        )}
        {!isNew && card.image && (big || shown) && (
          <a className="star-credit" href={card.image.page} target="_blank" rel="noreferrer noopener">
            {card.image.credit}
          </a>
        )}
        {!isNew && !big && (
          <p className="star-recall">
            <RecallAxis target={target}>
              <AxisStar id={card.id} domain={card.domain} recall={recall} due={due} target={target} />
            </RecallAxis>
            {pct(recall)} hatırlama olasılığı
            {state.fsrs.due > now && `, ${dueLabel(state.fsrs.due, now)} sorulacak`}
          </p>
        )}
      </div>
      <button type="button" className="icon-btn" onClick={onClose} aria-label="Kapat">
        <IconX width={18} height={18} />
      </button>
    </article>
  );
}
