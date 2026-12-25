import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { shortDate } from '../lib/dates';
import { hash01 } from '../lib/orbit';
import type { Domain } from '../lib/schema';
import type { DayStars as Days, DayStar } from '../lib/stats';

/**
 * Bütün grafiklerin ortak ölçüsü: solda karadelik (%0), sağda güvenli yörünge (%100).
 * Çubuk yok; her nokta gerçek bir karttır.
 */
export function RecallAxis({ target, children }: { target?: number; children?: ReactNode }) {
  return (
    <span className="axis" style={target === undefined ? undefined : ({ '--target': target } as CSSProperties)}>
      <span className="axis-hole" />
      {target !== undefined && <span className="axis-target" />}
      {children}
    </span>
  );
}

/** Ölçekte bir kart. Vadesi gelen kesikli çizginin solunda, gelmeyen sağında durur. */
export function AxisStar({
  id,
  domain,
  recall,
  due,
  target,
}: {
  id: string;
  domain: Domain;
  /** null: henüz öğrenilmemiş, dıştaki toz */
  recall: number | null;
  due: boolean;
  target: number;
}) {
  const x = recall === null ? 1 : due ? Math.min(recall, target - 0.015) : Math.max(recall, target + 0.015);
  return (
    <i
      className={`d-${domain}${recall === null ? ' hollow' : ''}`}
      style={{ '--x': x, '--y': hash01(`${id}y`) - 0.5 } as CSSProperties}
    />
  );
}

/** Tek tek sonuçlar: dolu nokta hatırlandı, boş nokta hatırlanmadı */
export function AnswerDots({ answers }: { answers: ReadonlyArray<boolean> }) {
  return (
    <span className="answers" aria-hidden>
      {answers.map((ok, i) => (
        <i key={i} className={ok ? undefined : 'hollow'} />
      ))}
    </span>
  );
}

const GAP = 2;
const HEIGHT = 150;
/** Ortadaki karadeliğin sütunu */
const HOLE = 56;

/** En kalabalık gün de sığsın diye noktaların boyu: olabildiğince büyük, en az 2 piksel */
export function dotSize(columnWidth: number, most: number, height = HEIGHT): number {
  for (let s = 11; s > 2; s -= 0.5) {
    const perRow = Math.max(1, Math.floor((columnWidth + GAP) / (s + GAP)));
    if (s <= columnWidth && Math.ceil(most / perRow) * (s + GAP) <= height) return s;
  }
  return 2;
}

/** Geçen günlerin tekrarları, bugün ve gelecek günlerin vadesi: gün başına bir sütun yıldız */
export function DayStars({ days }: { days: Days }) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setWidth(e.contentRect.width));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);

  const all = [...days.past, ...days.next];
  const most = Math.max(1, ...all.map((d) => d.stars.length));
  const col = (width - HOLE) / all.length - 3;
  const size = dotSize(col, most);
  /**
   * Altı günde bir tarih yazılır. Dar ekranda yazı sütundan geniştir: ortadaki “bugün”e ve kenara değmesin,
   * bugünün yıldızları da dünün tarihinin üstünde durmasın diye dördüncü günden başlanır
   */
  const ticked = (away: number) => away > 0 && away % 6 === (col < 20 ? 4 : 1);
  /** Dar ekranda sayılar birbirine girmesin: yalnızca iki yanın en kalabalık günü ve bugün yazılır */
  const counted = (list: Days['past'], i: number, today: boolean) =>
    col >= 20 || today || i === list.reduce((m, d, k) => (d.stars.length > list[m].stars.length ? k : m), 0);

  const column = (d: { date: Date; stars: DayStar[] }, when: string, tick: boolean, count: boolean, verb: string) => (
    <li key={when} title={`${when}: ${d.stars.length} kart ${verb}`}>
      <span className="sr-only">
        {when}: {d.stars.length} kart {verb}
      </span>
      <span className="day-stack" aria-hidden>
        {d.stars.map((s) => (
          <i key={s.cardId} className={`d-${s.domain}${s.ok === false ? ' hollow' : ''}`} />
        ))}
      </span>
      {count && d.stars.length > 0 && (
        <b aria-hidden style={{ bottom: stackHeight(d.stars.length, col, size) }}>
          {d.stars.length}
        </b>
      )}
      {tick && <small aria-hidden>{when}</small>}
    </li>
  );

  return (
    <div className="days" ref={ref} style={{ '--dot': `${size}px`, '--days-h': `${HEIGHT}px`, '--hole': `${HOLE}px` } as CSSProperties}>
      {width > 0 && (
        <>
          <ol>
            {days.past.map((d, i) => {
              const away = days.past.length - 1 - i;
              return column(d, away ? shortDate(d.date) : 'bugün', ticked(away), counted(days.past, i, false), 'çalışıldı');
            })}
          </ol>
          <span className="days-now">
            <span className="axis-hole" />
            <small>bugün</small>
          </span>
          <ol>
            {days.next.map((d, i) =>
              column(
                d,
                i === 0 ? 'bugün' : i === 1 ? 'yarın' : shortDate(d.date),
                ticked(i),
                counted(days.next, i, i === 0),
                'sırada',
              ),
            )}
          </ol>
        </>
      )}
    </div>
  );
}

function stackHeight(n: number, columnWidth: number, size: number): number {
  const perRow = Math.max(1, Math.floor((columnWidth + GAP) / (size + GAP)));
  return Math.ceil(n / perRow) * (size + GAP) + 26;
}
