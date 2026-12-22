import { useMemo, type CSSProperties } from 'react';
import type { Derived } from '../lib/state';
import type { QueueItem } from '../lib/srs';
import { hash01 } from '../lib/orbit';

/**
 * Oturumun ilerlemesi: solda karadelik, sağda güvenli yörünge. Her nokta bu oturumun bir kartı;
 * hatırlandıkça karadelikten uzaklaşır, bilinemeyen kart ufukta kalır.
 */
export function HorizonStrip({
  queue,
  index,
  before,
  results,
  data,
}: {
  queue: QueueItem[];
  index: number;
  before: ReadonlyMap<string, number>;
  results: ReadonlyArray<{ cardId: string; rating: number }>;
  data: Derived;
}) {
  const ids = useMemo(() => [...new Set(queue.map((q) => q.cardId))], [queue]);
  const last = new Map(results.map((r) => [r.cardId, r.rating]));
  const current = queue[index]?.cardId;
  const saved = [...last.values()].filter((r) => r > 1).length;
  return (
    <div
      className="horizon"
      role="progressbar"
      aria-label="Oturum"
      aria-valuemin={0}
      aria-valuemax={ids.length}
      aria-valuenow={saved}
      aria-valuetext={`${ids.length} karttan ${saved} tanesi tamam`}
    >
      <span className="horizon-hole" />
      {ids.map((id) => {
        const card = data.byId.get(id)?.card;
        const rating = last.get(id);
        const h = hash01(id);
        const unborn = rating === undefined && !before.get(id);
        // Yeni kart en dıştaki toz kuşağından gelir, öğrenilince yörüngeye oturur
        const x = unborn
          ? 0.93 + h * 0.07
          : rating === undefined
            ? (before.get(id) ?? 0) * 0.7
            : rating === 1
              ? 0.03
              : 0.76 + h * 0.13;
        return (
          <i
            key={id}
            className={`${card ? `d-${card.domain}` : ''}${id === current ? ' now' : ''}${unborn ? ' unborn' : ''}${rating && rating > 1 ? ' lit' : ''}`}
            style={{ '--x': x, '--y': hash01(`${id}y`) - 0.5 } as CSSProperties}
          />
        );
      })}
    </div>
  );
}
