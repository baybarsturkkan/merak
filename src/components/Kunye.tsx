import { contemporaries, eraT, midYear, whenText } from '../lib/atlas';
import type { Card } from '../lib/schema';
import type { CardState } from '../lib/state';
import { IconPin } from './Icons';

/**
 * Cevaptan sonra: olayın zamanı, yeri ve o yıllarda dünyada olanlar.
 * Yalnızca öğrenilen kartlar gösterilir; henüz sorulmamış bir cevap burada ele verilmez.
 */
export function Kunye({ card, all }: { card: Card; all: readonly CardState[] }) {
  const { when, where } = card;
  if (!when && !where) return null;
  const learned = all.filter((s) => !s.isNew && !s.suspended && s.card.when);
  const near = contemporaries(card, learned);
  return (
    <aside className="kunye">
      <p className="kunye-head">
        {when && <strong>{whenText(when)}</strong>}
        {where && (
          <span>
            <IconPin width={18} height={18} /> {where.name}
          </span>
        )}
      </p>
      {when && (
        <div className="era" aria-hidden>
          {learned.map((s) =>
            s.card.id === card.id ? null : (
              <span
                key={s.card.id}
                className={`d-${s.card.domain}`}
                style={{ left: `${eraT(midYear(s.card.when!)) * 100}%` }}
              />
            ),
          )}
          <i style={{ left: `${eraT(midYear(when)) * 100}%` }} />
        </div>
      )}
      {near.length > 0 && (
        <p className="kunye-near">
          Aynı yıllarda:{' '}
          {near.map((s, i) => (
            <span key={s.card.id}>
              {i > 0 && ', '}
              {s.card.label} <span className="muted">({whenText(s.card.when!)})</span>
            </span>
          ))}
        </p>
      )}
    </aside>
  );
}
