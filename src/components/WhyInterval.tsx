import { inDays, pct } from '../app/format';
import { formatDays, studyDay } from '../lib/dates';
import { recallNow, type FSRS, type Preview } from '../lib/srs';
import type { CardState } from '../lib/state';
import { useNarrow } from './media';

const H = 132;
const PAD = { l: 38, r: 12, t: 12, b: 24 };
const FLOOR = 0.75;
const LABELS = { 2: 'Zorlanarak', 3: 'Düşünerek', 4: 'Hemen' } as const;

/** “Neden bu süreler?”: düğmelerdeki günlerin arkasındaki unutma eğrileri */
export function WhyInterval({
  state,
  scheduler,
  now,
  previews,
}: {
  state: CardState;
  scheduler: FSRS;
  now: Date;
  previews: Record<1 | 2 | 3 | 4, Preview>;
}) {
  // Telefonda çizim küçülmez, daralır: yazılar okunur kalsın
  const W = useNarrow() ? 320 : 520;
  const target = Number(scheduler.parameters.request_retention);
  const span = Math.max(4, previews[4].days * 1.25);
  const x = (d: number) => PAD.l + (d / span) * (W - PAD.l - PAD.r);
  const y = (r: number) => PAD.t + ((1 - r) / (1 - FLOOR)) * (H - PAD.t - PAD.b);
  const curve = (s: number) => {
    const pts: string[] = [];
    for (let i = 0; i <= 60; i++) {
      const d = (i / 60) * span;
      const r = scheduler.forgetting_curve(d, s);
      if (r < FLOOR) break;
      pts.push(`${x(d).toFixed(1)},${y(r).toFixed(1)}`);
    }
    return pts.join(' ');
  };
  const elapsed = state.fsrs.last ? studyDay(now) - studyDay(state.fsrs.last) : 0;
  const recall = recallNow(state, scheduler, now);

  return (
    <details className="why-interval">
      <summary>Neden bu süreler?</summary>
      <p>
        {elapsed > 0 ? (
          <>
            Bu kartı {formatDays(elapsed)} önce gördün; hatırlama olasılığın{' '}
            <strong>{pct(recall)}</strong> düzeyine inmişti.{' '}
          </>
        ) : state.isNew ? (
          'Bu kartı ilk kez görüyorsun. '
        ) : (
          'Bu kartı bugün zaten gördün. '
        )}
        Her süre, hatırlama olasılığının yeniden {pct(target)} düzeyine ineceği gündür. Kolay geldiyse iz güçlüdür, eğri
        yavaş iner.
        {elapsed > 0 &&
          recall < target &&
          previews[3].days < elapsed &&
          ' Geç kalmış bir kartı hatırlamak süreyi uzatır, ama tek bir başarı eski tahmini tümden silmez; yeni süre bu yüzden aradan geçen zamandan kısa.'}
      </p>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Üç cevabın unutma eğrileri">
        {[1, target].map((r) => (
          <g key={r}>
            <line x1={PAD.l} x2={W - PAD.r} y1={y(r)} y2={y(r)} className={r === 1 ? 'grid' : 'target'} />
            <text x={PAD.l - 6} y={y(r) + 4} textAnchor="end">
              {pct(r)}
            </text>
          </g>
        ))}
        {([2, 3, 4] as const).map((g) => (
          <g key={g} className={`g${g}`}>
            <polyline points={curve(previews[g].stability)} />
            <circle cx={x(previews[g].days)} cy={y(Math.max(FLOOR, scheduler.forgetting_curve(previews[g].days, previews[g].stability)))} r={4.5} />
          </g>
        ))}
        <text x={PAD.l} y={H - 6}>
          bugün
        </text>
        <text x={W - PAD.r} y={H - 6} textAnchor="end">
          {inDays(Math.round(span))}
        </text>
      </svg>
      <ul className="why-legend">
        {([2, 3, 4] as const).map((g) => (
          <li key={g} className={`g${g}`}>
            {LABELS[g]}: <strong>{inDays(previews[g].days)}</strong>
          </li>
        ))}
      </ul>
      <p className="muted small">
        Hesap FSRS-6 ile yapılır: gerçek kullanıcıların yüz milyonlarca tekrarıyla sınanmış bir unutma modeli. Katsayıları
        ortalama kullanıcınındır; sana uyup uymadığını İstatistik gösterir. En kısa ara bir gündür, çünkü tekrarları günlere
        yaymak bir güne yığmaktan daha kalıcıdır.
      </p>
    </details>
  );
}
