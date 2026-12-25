import { useEffect, useRef, useState } from 'react';
import { useApp } from '../app/context';
import { bringIntoView } from '../app/focus';
import { localDateKey, monthLabel, shortDate } from '../lib/dates';
import { newId } from '../lib/dates';
import { readingsPerWeek, readingsThisWeek } from '../lib/stats';
import type { Reading } from '../lib/schema';
import type { ReadingView } from '../lib/state';
import { Page, Part } from '../components/Page';

const KINDS: Array<{ v: Reading['kind']; label: string }> = [
  { v: 'kitap', label: 'Kitap' },
  { v: 'makale', label: 'Makale' },
  { v: 'podcast', label: 'Podcast' },
  { v: 'belgesel', label: 'Belgesel' },
  { v: 'video', label: 'Video' },
  { v: 'diger', label: 'Diğer' },
];

const kindLabel = (k: Reading['kind']) => KINDS.find((x) => x.v === k)?.label ?? k;

/** Yalnızca web adresi tıklanır; eski kayıtta başka bir şey yazıyorsa düz yazı kalır */
const isWeb = (url: string) => /^https?:\/\//i.test(url);
/** “ornek.com/yazi” → “https://ornek.com/yazi” */
const withScheme = (url: string) => {
  const u = url.trim();
  return !u || /^[a-z][a-z\d+.-]*:/i.test(u) ? u : `https://${u}`;
};

export function emptyDraft(): Reading {
  return { id: '', title: '', author: '', kind: 'makale', url: '', date: localDateKey(new Date()), notes: '' };
}

/** Formdan gelen okumayı kaydedilecek biçime getirir: boş alanları atar, kimlik üretir */
export function cleanReading(r: Reading): Reading {
  return {
    id: r.id || `okuma-${newId().slice(0, 10)}`,
    title: r.title.trim(),
    kind: r.kind,
    date: r.date,
    ...(r.author?.trim() ? { author: r.author.trim() } : {}),
    ...(r.url?.trim() ? { url: r.url.trim() } : {}),
    ...(r.notes?.trim() ? { notes: r.notes.trim() } : {}),
    ...(r.guideId ? { guideId: r.guideId } : {}),
  };
}

export function Okuma() {
  const { data, record, now } = useApp();
  const [draft, setDraft] = useState<Reading | null>(null);
  const [blank] = useState(emptyDraft);
  const [open, setOpen] = useState<string | null>(null);
  /** Boş günlükteki ilk forma yazılmaya başlandı: başka cihazdan okuma gelse de form kapanmasın */
  const [writing, setWriting] = useState(false);
  /** Form kapanınca odak kaydedilen okumaya geçer, ekran okuyucu da söyler */
  const [saved, setSaved] = useState<{ id: string; text: string } | null>(null);
  useEffect(() => {
    if (saved) document.getElementById(saved.id)?.focus();
  }, [saved]);

  if (!data) return null;

  const save = (r: Reading) => {
    const clean = cleanReading(r);
    if (!record({ type: 'okuma', reading: clean })) {
      alert('Bu okuma kaydedilemedi. Tarihi ve bağlantıyı kontrol et.');
      return;
    }
    setDraft(null);
    setWriting(false);
    setOpen(clean.id);
    setSaved({ id: clean.id, text: `“${clean.title}” ${r.id ? 'kaydedildi' : 'günlüğe eklendi'}.` });
  };

  const groups = new Map<string, ReadingView[]>();
  for (const r of data.readings) {
    const k = r.date.slice(0, 7);
    groups.set(k, [...(groups.get(k) ?? []), r]);
  }
  const week = readingsThisWeek(data.readings, now);
  const goal = data.settings.weeklyReadingGoal;

  const weeks = readingsPerWeek(data.readings, now);
  const adding = draft && !draft.id;
  const empty = data.readings.length === 0;
  const form = (d: Reading, first = false) => (
    // key: başka bir okumanın "Düzenle"sine basılınca form o okumayla yeniden kurulsun
    <ReadingForm key={d.id || 'yeni'} draft={d} first={first} onCancel={first ? undefined : () => (setDraft(null), setWriting(false))} onSave={save} />
  );

  return (
    <Page
      title="Okuma günlüğü"
      lead={
        <p>
          Çok okuyanlar, zekâ ve okuma becerisi hesaba katıldığında bile daha çok şey biliyor. Yazdığın her okumadan iki üç
          yeni yıldız çıkar.
        </p>
      }
    >
      <p className="sr-only" role="status">
        {saved?.text}
      </p>
      <Part title="Bu hafta" note={<p>Haftalık hedefin {goal} okuma. Ayarlar’dan değiştirebilirsin.</p>}>
        <div className="week">
          <p className="lead">
            {week === 0 ? 'Henüz okuma yok.' : week >= goal ? `${week} okuma, hedef tamam.` : `${week} okuma, ${goal - week} kaldı.`}
          </p>
          <span className="goal" aria-hidden>
            {Array.from({ length: Math.max(goal, week) }, (_, i) => (
              <i key={i} className={i < week ? undefined : 'hollow'} />
            ))}
          </span>
          {!empty && !draft && (
            <button type="button" className="btn btn-primary" data-focus onClick={() => setDraft(emptyDraft())}>
              Okuma ekle
            </button>
          )}
        </div>
        {!empty && (
          <ol className="weeks" aria-label="Son sekiz hafta">
            {weeks.map((w, i) => (
              <li key={i}>
                <span aria-hidden>
                  {Array.from({ length: Math.min(12, w.count) }, (_, k) => (
                    <i key={k} />
                  ))}
                </span>
                <small>
                  {i === weeks.length - 1 ? 'bu hafta' : shortDate(w.start)}
                  <span className="sr-only">: {w.count} okuma</span>
                </small>
              </li>
            ))}
          </ol>
        )}
      </Part>

      {(adding || empty || writing) && (
        <Part
          title={empty ? 'İlk okuman' : 'Yeni okuma'}
          note={
            <p>
              Notların ne kadar zenginse kartlar o kadar iyi olur. Sonra bilgisayarda Claude Code’a <code>/okuma</code> yaz;
              bağlantı verdiysen sayfayı da okur.
            </p>
          }
        >
          <div onInput={() => setWriting(true)}>{form(adding ? draft : blank, empty)}</div>
        </Part>
      )}

      {[...groups].map(([month, items]) => (
        <Part key={month} title={monthLabel(month)} note={<p>{items.length} okuma</p>}>
          <div className="list">
            {items.map((r) =>
              draft?.id === r.id ? (
                <div key={r.id} className="list-item">
                  {form(draft)}
                </div>
              ) : (
                <div key={r.id} className="list-item">
                  <button
                    type="button"
                    id={r.id}
                    className="item-head"
                    aria-expanded={open === r.id}
                    onClick={() => setOpen(open === r.id ? null : r.id)}
                  >
                    <span>
                      <span className="item-title">{r.title}</span>
                      <span className="item-sub">
                        {[r.author, r.author ? kindLabel(r.kind).toLocaleLowerCase('tr') : kindLabel(r.kind), r.date.split('-').reverse().join('.')].filter(Boolean).join(', ')}
                      </span>
                    </span>
                    <span className={r.cardIds.length ? 'item-side' : 'item-side waiting'}>
                      {r.cardIds.length ? `${r.cardIds.length} kart` : 'kart bekliyor'}
                    </span>
                  </button>
                  {open === r.id && (
                    <ReadingDetail
                      reading={r}
                      onEdit={() => setDraft({ ...r })}
                      onDelete={() => {
                        if (confirm(`“${r.title}” günlükten silinsin mi? Kartları silinmez.`)) {
                          record({ type: 'okuma-sil', readingId: r.id });
                          setSaved({ id: '', text: `“${r.title}” silindi.` });
                        }
                      }}
                    />
                  )}
                </div>
              ),
            )}
          </div>
        </Part>
      ))}
    </Page>
  );
}

function ReadingDetail({ reading, onEdit, onDelete }: { reading: ReadingView; onEdit: () => void; onDelete: () => void }) {
  const { data } = useApp();
  return (
    <div className="item-body">
      {reading.url &&
        (isWeb(reading.url) ? (
          <a href={reading.url} target="_blank" rel="noreferrer noopener" className="small">
            {reading.url}
          </a>
        ) : (
          <p className="small">{reading.url}</p>
        ))}
      {reading.notes ? <p style={{ whiteSpace: 'pre-wrap' }}>{reading.notes}</p> : <p className="muted small">Not yok.</p>}
      {reading.cardIds.length > 0 && (
        <div className="stack" style={{ gap: 6 }}>
          <span className="prompt-label">Bu okumadan çıkan kartlar</span>
          <ul className="plain">
            {reading.cardIds.map((id) => {
              const c = data?.byId.get(id)?.card;
              return c ? <li key={id}>{c.question}</li> : null;
            })}
          </ul>
        </div>
      )}
      <div className="row">
        <button type="button" className="btn btn-sm" onClick={onEdit}>
          Düzenle
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onDelete}>
          Sil
        </button>
      </div>
    </div>
  );
}

export function ReadingForm({
  draft,
  onSave,
  onCancel,
  first = false,
}: {
  draft: Reading;
  onSave: (r: Reading) => void;
  onCancel?: () => void;
  /** Sayfada kendiliğinden açık duran form: odağı ve kaydırmayı ele geçirmez */
  first?: boolean;
}) {
  const [r, setR] = useState<Reading>(draft);
  const set = (patch: Partial<Reading>) => setR((x) => ({ ...x, ...patch }));
  const formRef = useRef<HTMLFormElement>(null);
  // Açılan form ekranın dışında kalmasın
  useEffect(() => {
    if (!first) bringIntoView(formRef.current);
  }, [first]);
  return (
    <form
      ref={formRef}
      className="sheet"
      onSubmit={(e) => {
        e.preventDefault();
        if (r.title.trim()) onSave(r);
      }}
    >
      <label className="field">
        Başlık
        <input type="text" required value={r.title} onChange={(e) => set({ title: e.target.value })} autoFocus={!first} />
      </label>
      <div className="grid-2">
        <label className="field">
          Tür
          <select value={r.kind} onChange={(e) => set({ kind: e.target.value as Reading['kind'] })}>
            {KINDS.map((k) => (
              <option key={k.v} value={k.v}>
                {k.label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          Tarih
          <input type="date" required min="1900-01-01" max={localDateKey(new Date())} value={r.date} onChange={(e) => set({ date: e.target.value })} />
        </label>
      </div>
      <label className="field">
        Yazar / kaynak <span className="hint">isteğe bağlı</span>
        <input type="text" value={r.author ?? ''} onChange={(e) => set({ author: e.target.value })} />
      </label>
      <label className="field">
        Bağlantı <span className="hint">isteğe bağlı; Claude Code sayfayı okuyabilir</span>
        <input
          type="url"
          value={r.url ?? ''}
          onChange={(e) => set({ url: e.target.value })}
          onBlur={() => set({ url: withScheme(r.url ?? '') })}
          onKeyDown={(e) => e.key === 'Enter' && set({ url: withScheme(r.url ?? '') })}
          pattern="https?://.+"
          title="https:// ile başlayan bir web adresi"
          placeholder="https://"
        />
      </label>
      <label className="field">
        Aklında kalanlar
        <span className="hint">Önemli noktalar, şaşırdığın şeyler. Kartlar bunlardan çıkacak.</span>
        <textarea rows={5} value={r.notes ?? ''} onChange={(e) => set({ notes: e.target.value })} />
      </label>
      <div className="row">
        <button type="submit" className="btn btn-primary">
          {draft.id ? 'Kaydet' : 'Günlüğe ekle'}
        </button>
        {onCancel && (
          <button type="button" className="btn btn-ghost" onClick={onCancel}>
            Vazgeç
          </button>
        )}
      </div>
    </form>
  );
}
