import { useMemo, useState } from 'react';
import { useApp } from '../app/context';
import { go } from '../app/router';
import { num, pct } from '../app/format';
import { introducedToday, type CardState, type Derived } from '../lib/state';
import { isDue, recallNow } from '../lib/srs';
import { activityByDay, pendingReadings, readingsThisWeek, streak, trueRetention, typicalSeconds } from '../lib/stats';
import { addDays, formatInterval } from '../lib/dates';
import { GUIDE_AREA_LABELS } from '../lib/schema';
import { suggestItem } from '../lib/guide';
import { Sky } from '../components/Sky';
import { StarCard } from '../components/StarCard';
import { IconArrow, IconBook, IconCompass, IconWarn } from '../components/Icons';
import { rememberArea } from './Rehber';

/** Kaydırıcının durakları (gün): yakın günler sık, uzaklar seyrek */
const HORIZON = [0, 1, 3, 7, 14, 30, 60, 90, 180, 365] as const;
const horizonLabel = (d: number) =>
  d === 0 ? 'bugün' : d === 365 ? '1 yıl sonra' : d >= 60 ? `${d / 30} ay sonra` : `${d} gün sonra`;

function average(xs: number[]): number | null {
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
}

export function Bugun() {
  const { data, loading } = useApp();
  if (!data || loading) {
    return (
      <div className="page wide">
        <div className="sky sky-empty" aria-hidden />
        <p className="muted" style={{ textAlign: 'center' }}>
          Yıldızlar diziliyor…
        </p>
      </div>
    );
  }
  return <Home data={data} />;
}

function Home({ data }: { data: Derived }) {
  const { now, problems, guides } = useApp();
  const [selected, setSelected] = useState<string | null>(null);
  const [step, setStep] = useState(0);

  const active = data.states.filter((s) => !s.suspended);
  const learned = active.filter((s) => !s.isNew);
  const due = active.filter((s) => isDue(s, now));
  const newLeft = Math.max(0, data.settings.newPerDay - introducedToday(data.reviews, now));
  const fresh = Math.min(newLeft, active.length - learned.length);
  const total = due.length + fresh;
  const pace = typicalSeconds(data.reviews);
  const minutes = Math.max(1, Math.round((due.length * pace.tekrar + fresh * pace.yeni) / 60));
  const next = learned
    .filter((s) => s.fsrs.due > now && !isDue(s, now))
    .sort((a, b) => a.fsrs.due.getTime() - b.fsrs.due.getTime())[0];

  const at = useMemo(() => (step === 0 ? now : addDays(now, HORIZON[step])), [now, step]);
  const activity = useMemo(() => activityByDay(data.reviews), [data.reviews]);
  const recallToday = average(learned.map((s) => recallNow(s, data.scheduler, now)));
  const recallThen = average(learned.map((s) => recallNow(s, data.scheduler, at)));

  // Bir aydır çalışılmadıysa son bilinen oran gösterilir
  const recent = trueRetention(data.reviews, addDays(now, -30));
  const retention = recent.n > 0 ? recent : trueRetention(data.reviews, new Date(0));
  const days = streak(data.reviews, now);
  const weekReads = readingsThisWeek(data.readings, now);
  const flagged = data.states.filter((s) => s.flag).length;
  const star = selected ? data.byId.get(selected) : undefined;

  const headline =
    learned.length === 0
      ? 'Gökyüzün boş. İlk yıldızını yak.'
      : due.length > 0
        ? `${num(due.length)} yıldızın sönüyor.`
        : fresh > 0
          ? `Hepsi parlak. ${num(fresh)} yeni yıldız yakabilirsin.`
          : 'Gökyüzün bugün tamam.';
  const sub =
    total > 0
      ? `${due.length > 0 && fresh > 0 ? `${num(fresh)} yeni yıldız da sırada. ` : ''}Hepsi yaklaşık ${minutes} dakika; istediğin yerde bırakabilirsin.`
      : next
        ? `Sıradaki tekrar ${formatInterval(next.fsrs.due.getTime() - now.getTime())} sonra. Bu arada bir oyun oyna ya da bir şey oku.`
        : 'Bu arada bir oyun oyna ya da bir şey oku.';

  return (
    <div className="page wide home">
      <section className="home-top">
        <Sky
          states={data.states}
          scheduler={data.scheduler}
          now={now}
          at={at}
          activity={activity}
          selected={selected}
          onSelect={setSelected}
        >
          <button type="button" className="hub" onClick={() => go(total > 0 ? 'calis' : 'oyun')}>
            <strong>{total > 0 ? num(total) : '✓'}</strong>
            <span>{total > 0 ? 'Çalış' : 'Oyna'}</span>
          </button>
        </Sky>

        <div className="home-side">
          <header className="home-head">
            <p className="eyebrow">
              {now.toLocaleDateString('tr-TR', { weekday: 'long', day: 'numeric', month: 'long' })}
            </p>
            <h1>{headline}</h1>
            <p>{sub}</p>
          </header>

          {star ? (
            <StarCard
              state={star}
              recall={recallNow(star, data.scheduler, at)}
              now={now}
              onClose={() => setSelected(null)}
            />
          ) : (
            <p className="home-legend">
              Her yıldız bir kart. Merkez en eski çağ, kenar bugün. Parlaklık, o bilgiyi şu an hatırlama olasılığın.
              Tabağı çevir, bir yıldıza dokun.
            </p>
          )}

          {learned.length > 0 && (
            <div className="forecast">
              <label htmlFor="ufuk">
                Hiç çalışmazsan, <strong>{horizonLabel(HORIZON[step])}</strong>
              </label>
              <input
                id="ufuk"
                type="range"
                min={0}
                max={HORIZON.length - 1}
                value={step}
                onChange={(e) => setStep(Number(e.target.value))}
                aria-valuetext={`${horizonLabel(HORIZON[step])}, ortalama hatırlama ${pct(recallThen)}`}
              />
              <p>
                Ortalama hatırlama olasılığın {pct(recallToday)}
                {step > 0 && (
                  <>
                    {' '}
                    iken <strong>{pct(recallThen)}</strong> olur
                  </>
                )}
                .
              </p>
            </div>
          )}

          <dl className="home-facts">
            <div>
              <dt>Yanan yıldız</dt>
              <dd>
                {num(learned.length)}
                <small> / {num(active.length)}</small>
              </dd>
            </div>
            <div>
              <dt>Gerçek hatırlama</dt>
              <dd>{pct(retention.rate)}</dd>
            </div>
            <div>
              <dt>Seri</dt>
              <dd>
                {days}
                <small> gün</small>
              </dd>
            </div>
            <div>
              <dt>Bu hafta okuma</dt>
              <dd>
                {weekReads}
                <small> / {data.settings.weeklyReadingGoal}</small>
              </dd>
            </div>
          </dl>
        </div>
      </section>

      <Fading states={due} data={data} now={now} onPick={setSelected} />

      <ReadingRow data={data} guides={guides} />

      {flagged > 0 && (
        <div className="callout callout-warn">
          <IconWarn />
          <span>
            {flagged} kart hatalı işaretli. Claude Code’da <code>/kart-duzelt</code> ile düzeltilebilir.
          </span>
        </div>
      )}

      {problems.length > 0 && (
        <details className="callout callout-warn">
          <summary>{problems.length} veri satırı okunamadı</summary>
          <ul className="plain">
            {problems.slice(0, 10).map((p, i) => (
              <li key={i}>{p}</li>
            ))}
          </ul>
        </details>
      )}

      <details className="why-app">
        <summary>Bu uygulama neden böyle çalışıyor?</summary>
        <ul className="plain">
          <li>
            <strong>Kendini test etmek</strong> yeniden okumaktan çok daha etkili. Bu yüzden cevap görünmeden önce
            yazıyor ya da aklından söylüyorsun.
          </li>
          <li>
            <strong>Aralıklı tekrar (FSRS)</strong> kartları unutmak üzereyken getirir. Gökyüzündeki parlaklık bu
            hesabın kendisidir; bildiğin kartlar silinmez, seyrekleşir.
          </li>
          <li>
            <strong>Önce tahmin etmek</strong>, yanılsan bile, yeni bilgiyi daha iyi hatırlatır.
          </li>
          <li>
            <strong>Emin olduğun hatalar</strong> düzeltildiğinde en iyi hatırlananlardır; bu yüzden cevaptan önce
            güvenini soruyoruz.
          </li>
          <li>
            <strong>Merak</strong> hafızayı güçlendirir. Merak ettiğin alanlardan daha çok yeni kart gelir, ama genişlik
            için diğer alanlar da karışır.
          </li>
          <li>
            <strong>Yeni kartların zorluğu</strong> sana göre ayarlanır: zaten bildiklerin azalır, şaşırtanlar çoğalır.
          </li>
        </ul>
      </details>
    </div>
  );
}

/** Sönmek üzere olanların görselleri: cevap değil, ipucu */
function Fading({
  states,
  data,
  now,
  onPick,
}: {
  states: CardState[];
  data: Derived;
  now: Date;
  onPick: (id: string) => void;
}) {
  const list = states
    .filter((s) => s.card.image)
    .map((s) => ({ s, recall: recallNow(s, data.scheduler, now) }))
    .sort((a, b) => a.recall - b.recall)
    .slice(0, 12);
  if (list.length < 2) return null;
  return (
    <section className="fading">
      <h2>Bunları hâlâ hatırlıyor musun?</h2>
      <ul>
        {list.map(({ s, recall }) => (
          <li key={s.card.id}>
            <button
              type="button"
              onClick={() => {
                onPick(s.card.id);
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              aria-label={`${s.card.image!.alt} Hatırlama olasılığı ${pct(recall)}.`}
            >
              <img
                src={s.card.image!.src}
                alt=""
                loading="lazy"
                crossOrigin="anonymous"
                referrerPolicy="no-referrer"
                style={{ filter: `saturate(${0.25 + recall * 0.75}) brightness(${0.55 + recall * 0.45})` }}
              />
              <span>{pct(recall)}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function ReadingRow({ data, guides }: { data: Derived; guides: ReturnType<typeof useApp>['guides'] }) {
  const pending = pendingReadings(data.readings).length;
  const suggestion = suggestItem(guides, data.readings, data.domainInterest);
  return (
    <section className="reading-row">
      <div>
        <h2>Okuduklarından yıldız yap</h2>
        <p>
          {pending > 0 ? (
            <>
              {pending} okuma kart bekliyor. Bilgisayarda Claude Code’a <code>/okuma</code> yaz; her birinden 2–3 kart
              çıkar.
            </>
          ) : (
            'Genel kültürü en çok artıran şey ne kadar okuduğun. Okuduğunu ekle, ondan kart çıksın.'
          )}
        </p>
        <button type="button" className="btn" onClick={() => go('okuma')}>
          <IconBook width={18} height={18} /> Okuma ekle
        </button>
      </div>
      {suggestion && (
        <a className="suggest" href="#/rehber" onClick={() => rememberArea(suggestion.guide.area)}>
          <IconCompass />
          <span>
            <span className="muted">{GUIDE_AREA_LABELS[suggestion.guide.area]} rehberinden sana uygun:</span>
            <strong>{suggestion.item.title}</strong>
            {suggestion.item.author && <span className="muted">{suggestion.item.author}</span>}
          </span>
          <IconArrow />
        </a>
      )}
    </section>
  );
}
