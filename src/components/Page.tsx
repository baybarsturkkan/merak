import { useEffect, useRef, type ReactNode } from 'react';
import type { GuideArea } from '../lib/schema';

/** İç sayfaların iskeleti: başlıklar solda, içerik sağda, hepsi üst çubukla aynı hizada */
export function Page({ title, lead, children }: { title: string; lead?: ReactNode; children: ReactNode }) {
  return (
    <div className="page">
      <header className="page-head">
        <h1>{title}</h1>
        {lead && <div className="page-lead">{lead}</div>}
      </header>
      {children}
    </div>
  );
}

/** Sayfanın bir bölümü. Kutu yok: ayrımı boşluk ve hiza yapar. */
export function Part({ title, note, children }: { title: string; note?: ReactNode; children: ReactNode }) {
  return (
    <section className="part">
      <div className="part-head">
        <h2>{title}</h2>
        {note && <div className="part-note">{note}</div>}
      </div>
      <div className="part-body">{children}</div>
    </section>
  );
}

export interface AreaItem<T extends string> {
  key: T;
  label: string;
  /** Adın yanındaki sayı ya da simge */
  extra?: ReactNode;
}

/** Alan seçimi: geniş ekranda sol kenarda liste, telefonda yatay şerit */
export function AreaNav<T extends GuideArea | 'hepsi'>({
  items,
  value,
  onChange,
}: {
  items: ReadonlyArray<AreaItem<T>>;
  value: T;
  onChange: (v: T) => void;
}) {
  const ref = useRef<HTMLElement>(null);
  // Telefonda seçili alan şeritte görünür olsun (sayfayı dikey kaydırmadan)
  useEffect(() => {
    const strip = ref.current;
    const el = strip?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!el || !strip || strip.scrollWidth <= strip.clientWidth) return;
    const a = el.getBoundingClientRect();
    const s = strip.getBoundingClientRect();
    strip.scrollLeft += a.left + a.width / 2 - (s.left + s.width / 2);
  }, [value, items.length]);

  return (
    <nav className="areas" aria-label="Alanlar" ref={ref}>
      {items.map((it) => (
        <button
          key={it.key}
          type="button"
          className={`area d-${it.key}`}
          aria-pressed={it.key === value}
          onClick={() => onChange(it.key)}
        >
          <span className="dot" aria-hidden />
          <span>{it.label}</span>
          {it.extra !== undefined && <span className="area-extra">{it.extra}</span>}
        </button>
      ))}
    </nav>
  );
}
