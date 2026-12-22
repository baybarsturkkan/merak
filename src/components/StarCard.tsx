import { useState } from 'react';
import { pct } from '../app/format';
import { whenText } from '../lib/atlas';
import { formatInterval } from '../lib/dates';
import { DOMAIN_LABELS } from '../lib/schema';
import type { CardState } from '../lib/state';
import { IconX } from './Icons';

/** Seçilen yıldızın künyesi. Yanmamış yıldızda cevap ele verilmez. */
export function StarCard({
  state,
  recall,
  now,
  big = false,
  onClose,
}: {
  state: CardState;
  recall: number;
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
          {!isNew && card.when && ` · ${whenText(card.when)}`}
          {!isNew && card.where && ` · ${card.where.name}`}
        </p>
        <h2>{isNew ? 'Bu yıldız henüz yanmadı' : (card.label ?? card.question)}</h2>
        <p>{big ? card.why : card.question}</p>
        {isNew ? (
          <p className="muted small">Çalışırken karşına çıkınca yanacak.</p>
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
            <span className="meter" aria-hidden>
              <span style={{ width: `${recall * 100}%` }} />
            </span>
            {pct(recall)} hatırlama olasılığı
            {state.fsrs.due > now && `, ${formatInterval(state.fsrs.due.getTime() - now.getTime())} sonra sorulacak`}
          </p>
        )}
      </div>
      <button type="button" className="icon-btn" onClick={onClose} aria-label="Kapat">
        <IconX width={18} height={18} />
      </button>
    </article>
  );
}
