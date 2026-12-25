import { useMemo, useState, type ReactNode } from 'react';
import { useApp } from '../app/context';
import { bringIntoView } from '../app/focus';
import { findInLog, orderedItems, readingKind, sortGuides } from '../lib/guide';
import {
  GUIDE_AREA_LABELS,
  LEVEL_LABELS,
  LEVELS,
  SOURCE_KIND_LABELS,
  type Guide,
  type GuideArea,
  type GuideItem,
  type Reading,
  type SourceKind,
} from '../lib/schema';
import type { ReadingView } from '../lib/state';
import { IconCheck, IconSpark } from '../components/Icons';
import { AreaNav, Page } from '../components/Page';
import { ReadingForm, cleanReading, emptyDraft } from './Okuma';

const AREA_KEY = 'merak:rehber-alan';

function loadArea(): GuideArea | null {
  try {
    return (localStorage.getItem(AREA_KEY) as GuideArea | null) ?? null;
  } catch {
    return null;
  }
}

/** Bugün sayfasındaki öneriden gelince doğru alan açılsın */
export function rememberArea(a: GuideArea) {
  saveArea(a);
}

function saveArea(a: GuideArea) {
  try {
    localStorage.setItem(AREA_KEY, a);
  } catch {
    /* gizli pencere vb. */
  }
}

function dateLabel(iso: string): string {
  const d = new Date(`${iso.slice(0, 10)}T12:00:00`);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' });
}

export function Rehber() {
  const { data, guides, record } = useApp();
  const sorted = useMemo(() => sortGuides(guides), [guides]);
  const [area, setAreaState] = useState<GuideArea | null>(loadArea);
  const [kind, setKind] = useState<SourceKind | 'hepsi'>('hepsi');
  const [onlyTr, setOnlyTr] = useState(false);
  const [onlyFree, setOnlyFree] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [draft, setDraft] = useState<{ item: GuideItem; reading: Reading } | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  if (!data) return null;

  if (sorted.length === 0) {
    return (
      <Page
        title="Rehber"
        lead={
          <>
            <p className="lead">Rehber henüz hazır değil.</p>
            <p>
              Bilgisayarda Claude Code’a <code>/rehber</code> yaz; alanlara göre kitap, podcast, belgesel ve ders araştırıp buraya
              eklesin.
            </p>
          </>
        }
      >
        {null}
      </Page>
    );
  }

  const guide: Guide = sorted.find((g) => g.area === area) ?? sorted[0];
  const setArea = (a: GuideArea) => {
    setAreaState(a);
    saveArea(a);
    setOpen(null);
    setDraft(null);
    setSaved(null);
  };

  const items = orderedItems(guide);
  const kindsHere = [...new Set(guide.items.map((i) => i.kind))];
  const visible = items.filter(
    (i) => (kind === 'hepsi' || i.kind === kind) && (!onlyTr || i.lang === 'tr') && (!onlyFree || i.free),
  );
  const byId = new Map(guide.items.map((i) => [i.id, i]));
  const doneCount = guide.items.filter((i) => findInLog(i, data.readings)).length;

  const reveal = (id: string) => {
    setKind('hepsi');
    setOnlyTr(false);
    setOnlyFree(false);
    setOpen(id);
    requestAnimationFrame(() => bringIntoView(document.getElementById(`kaynak-${id}`), 'center'));
  };

  const startLog = (item: GuideItem) => {
    setSaved(null);
    setDraft({
      item,
      reading: {
        ...emptyDraft(),
        title: item.title,
        author: item.author ?? '',
        kind: readingKind(item.kind),
        url: item.url ?? '',
        guideId: item.id,
      },
    });
  };

  const count = (n: number, word: string) => (n ? `${n} ${word}` : '');
  return (
    <Page
      title="Rehber"
      lead={
        <p>
          Alanlara göre seçilmiş kitaplar, podcast’ler, belgeseller ve dersler. Geniş okumak, tek alanda derinleşmek kadar değerli.
        </p>
      }
    >
      <div className="split">
        <div className="split-side">
          <AreaNav
            items={sorted.map((g) => ({
              key: g.area,
              label: GUIDE_AREA_LABELS[g.area],
              extra:
                g.area !== 'genel' && (data.domainCuriosity[g.area] ?? 0) >= 2.5 ? (
                  <IconSpark width={16} height={16} aria-label="Merakın yüksek olduğu alan" />
                ) : undefined,
            }))}
            value={guide.area}
            onChange={setArea}
          />
        </div>

        <div className={`split-main guide d-${guide.area}`}>
          <section>
            <h2>{GUIDE_AREA_LABELS[guide.area]}</h2>
            <p className="lead">{guide.intro}</p>
            <p className="muted small">
              {[
                `${guide.items.length} kaynak`,
                count(guide.items.filter((i) => i.lang === 'tr').length, 'Türkçe'),
                count(guide.items.filter((i) => i.free).length, 'ücretsiz'),
                count(doneCount, 'günlüğünde'),
              ]
                .filter(Boolean)
                .join(', ')}
              . Son güncelleme {dateLabel(guide.updatedAt)}.
            </p>
          </section>

          <section>
            <h2>Yol haritası</h2>
            <ol className="route">
              {guide.path.map((step, i) => {
                const items = step.items.flatMap((id) => byId.get(id) ?? []);
                const read = items.filter((it) => findInLog(it, data.readings)).length;
                return (
                  <li key={i} className={items.length > 0 && read === items.length ? 'done' : undefined}>
                    <h3>{step.title}</h3>
                    <p>{step.text}</p>
                    {items.length > 0 && (
                      <p className="route-items">
                        {items.map((it) => (
                          <button key={it.id} type="button" className="link-btn" onClick={() => reveal(it.id)}>
                            {findInLog(it, data.readings) && <IconCheck width={15} height={15} aria-label="Günlüğünde" />}
                            {it.title}
                          </button>
                        ))}
                      </p>
                    )}
                  </li>
                );
              })}
            </ol>
          </section>

          <section>
            <div className="spread">
              <h2>Kaynaklar</h2>
              <div className="row">
                <select
                  className="compact"
                  value={kind}
                  onChange={(e) => setKind(e.target.value as SourceKind | 'hepsi')}
                  aria-label="Tür"
                >
                  <option value="hepsi">Bütün türler</option>
                  {kindsHere.map((k) => (
                    <option key={k} value={k}>
                      {SOURCE_KIND_LABELS[k]}
                    </option>
                  ))}
                </select>
                <button type="button" className="toggle" aria-pressed={onlyTr} onClick={() => setOnlyTr((v) => !v)}>
                  Türkçe
                </button>
                <button type="button" className="toggle" aria-pressed={onlyFree} onClick={() => setOnlyFree((v) => !v)}>
                  Ücretsiz
                </button>
              </div>
            </div>

            {visible.length === 0 && <p className="muted">Bu seçime uyan kaynak yok. Filtrelerden birini kaldır.</p>}

            {LEVELS.map((level) => {
              const group = visible.filter((i) => i.level === level);
              if (!group.length) return null;
              return (
                <div key={level} className="level">
                  <h3>{LEVEL_LABELS[level]}</h3>
                  <div className="list">
                    {group.map((it) => (
                      <SourceRow
                        key={it.id}
                        item={it}
                        inLog={findInLog(it, data.readings)}
                        open={open === it.id}
                        onToggle={() => setOpen(open === it.id ? null : it.id)}
                        onLog={() => startLog(it)}
                        saved={saved === it.id}
                        form={
                          draft?.item.id === it.id ? (
                            <ReadingForm
                              draft={draft.reading}
                              onCancel={() => setDraft(null)}
                              onSave={(r) => {
                                record({ type: 'okuma', reading: cleanReading(r) });
                                setDraft(null);
                                setSaved(it.id);
                              }}
                            />
                          ) : null
                        }
                      />
                    ))}
                  </div>
                </div>
              );
            })}
          </section>

          {guide.tips.length > 0 && (
            <section>
              <h2>İpuçları</h2>
              <ul className="plain">
                {guide.tips.map((t, i) => (
                  <li key={i}>{t}</li>
                ))}
              </ul>
            </section>
          )}

          <p className="muted small">
            Rehberi genişletmek ya da merakına göre yenilemek için Claude Code’a <code>/rehber</code> yaz.
          </p>
        </div>
      </div>
    </Page>
  );
}

function SourceRow({
  item,
  inLog,
  open,
  onToggle,
  onLog,
  saved,
  form,
}: {
  item: GuideItem;
  inLog: ReadingView | undefined;
  open: boolean;
  onToggle: () => void;
  onLog: () => void;
  saved: boolean;
  form: ReactNode;
}) {
  return (
    <div className="list-item" id={`kaynak-${item.id}`}>
      <button type="button" className="item-head" aria-expanded={open} onClick={onToggle}>
        <span>
          <span className="item-title">{item.title}</span>
          {item.author && <span className="item-sub">{item.author}</span>}
        </span>
        <span className={inLog ? 'item-side good' : 'item-side'}>
          {inLog
            ? 'günlüğünde'
            : [SOURCE_KIND_LABELS[item.kind], item.lang === 'tr' ? 'Türkçe' : 'İngilizce', item.free && 'ücretsiz']
                .filter(Boolean)
                .join(', ')}
        </span>
      </button>
      {open && (
        <div className="item-body">
          {item.original && <p className="muted small">Özgün adı: {item.original}</p>}
          <p>{item.why}</p>
          {item.size && <p className="muted small">{item.size}</p>}
          {saved && (
            <p className="good" role="status" data-focus>
              Günlüğe eklendi. Claude Code’da <code>/okuma</code> yazınca bu kaynaktan kart çıkarılır.
            </p>
          )}
          {form ?? (
            <div className="row">
              {item.url && (
                <a className="btn btn-sm" href={item.url} target="_blank" rel="noreferrer noopener">
                  Kaynağı aç
                </a>
              )}
              {inLog ? (
                <span className="muted small">
                  {inLog.date.split('-').reverse().join('.')} tarihinde günlüğe eklendi
                  {inLog.cardIds.length ? `, ${inLog.cardIds.length} kart çıktı` : ''}
                </span>
              ) : (
                <button type="button" className="btn btn-primary btn-sm" onClick={onLog}>
                  Bitirdim, günlüğe ekle
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
