import { useState } from 'react';
import { dueLabel, pct } from '../app/format';
import { whenText } from '../lib/atlas';
import { DOMAIN_LABELS } from '../lib/schema';
import type { CardState } from '../lib/state';
import { IconX } from './Icons';
import { AxisStar, RecallAxis } from './Plots';

/** Seçilen yıldızın künyesi. Yanmamış yıldızda cevap ele verilmez. */
export function StarCard({
  state,
  recall,
  target,
  due,
  now,
  big = false,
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
  onClose: () => void;
}) {
  const { card, isNew } = state;
  const [open, setOpen] = useState<string | null>(null);
  const shown = open === card.id;
  return (
    <article className={`star-card d-${card.domain}${big ? ' big' : ''}`} aria-live="polite">
      {!isNew && card.image && <img src={card.image.src} alt="" crossOrigin="anonymous" referrerPolicy="no-referrer" />}
      <div className="star-body">
        <p className="star-domain">
          <span className="dot" /> {DOMAIN_LABELS[card.domain]}
          {!isNew && card.when && `, ${whenText(card.when)}`}
          {!isNew && card.where && `, ${card.where.name}`}
        </p>
        <h2>{isNew ? 'Bu yıldız henüz doğmadı' : (card.label ?? card.question)}</h2>
        <p>{big ? card.why : card.question}</p>
        {isNew ? (
          <p className="muted small">Şimdilik toz kuşağında. Çalışırken karşına çıkınca doğacak.</p>
        ) : big ? null : shown ? (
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
