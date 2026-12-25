import type { ReactNode } from 'react';
import { useApp } from '../app/context';
import { num, pct } from '../app/format';
import { DOMAIN_LABELS } from '../lib/schema';
import {
  activeDays,
  answerTrail,
  calibration,
  confidentErrors,
  dayStars,
  domainBreakdown,
  MODEL_MIN,
  modelCheck,
  modelVerdict,
  steadyRetention,
  streak,
  trueRetention,
} from '../lib/stats';
import { isDue, recallNow } from '../lib/srs';
import { addDays } from '../lib/dates';
import { AnswerDots, AxisStar, DayStars, RecallAxis } from '../components/Plots';
import { Page, Part } from '../components/Page';

const CONF_LABEL = { 1: 'Tahmin', 2: 'Sanırım', 3: 'Eminim' } as const;

export function Istatistik() {
  const { data, now } = useApp();
  if (!data) return null;

  const target = data.settings.retention;
  const month = trueRetention(data.reviews, addDays(now, -30));
  const ever = trueRetention(data.reviews, new Date(0));
  const steady = steadyRetention(data.reviews, now);
  const cal = calibration(data.reviews);
  const domains = domainBreakdown(data, now);
  const errors = confidentErrors(data.reviews, 12);
  const mature = domains.reduce((a, d) => a + d.olgun, 0);
  const learned = data.states.filter((s) => !s.isNew && !s.suspended);
  const sure = cal[2];
  const days = streak(data.reviews, now);
  const active = activeDays(data.reviews, now);
  const model = modelCheck(data.states, data.scheduler);

  return (
    <Page
      title="İstatistik"
      lead={
        <>
          <p className="lead">
            {month.n > 0
              ? `Son 30 günde ${num(month.n)} kez soruldu, ${num(month.success)} kez hatırladın.`
              : ever.n > 0
                ? `Son 30 günde tekrar yapmadın. Ondan önce ${num(ever.n)} soruda ${num(ever.success)} kez hatırlamıştın.`
                : 'Henüz sonuç yok. Bir kartı başka bir gün yeniden gördüğünde burası dolmaya başlar.'}
          </p>
          {ever.n > 0 && (
            <p>
              {steady.n === month.n ? 'Oranın' : 'Bütün cevaplarında oranın'} {pct(steady.rate)}, hedefin {pct(target)}.{' '}
              {days > 1
                ? `${num(days)} gündür çalışıyorsun; tek boş gün seriyi bozmaz.`
                : active > 0
                  ? `Son 30 günde ${num(active)} gün çalıştın.`
                  : ''}{' '}
              {mature > 0
                ? `${num(learned.length)} yıldızından ${num(mature)} tanesi en az üç hafta dayanacak kadar sağlam.`
                : 'Henüz üç hafta dayanacak kadar sağlam bir yıldızın yok.'}
            </p>
          )}
        </>
      }
    >
      <Part
        title="Geçen ve gelecek iki hafta"
        note={
          <p>
            Her nokta bir kart, rengi alanı. Solda çalıştıkların: boş nokta, o gün ilk soruşta bilemediğin. Sağda tekrar vakti
            gelecekler; gecikenler bugünde birikir.
          </p>
        }
      >
        <DayStars days={dayStars(data, now)} />
      </Part>

      <Part
        title="Alanlara göre"
        note={
          <p>
            Solda karadelik, yani unutmak; sağda güvenli yörünge. Kesikli çizgi {pct(target)} hedefin: solunda kalanın tekrar
            vakti gelmiş. Yanında son 30 günde kaç sorudan kaçını hatırladığın ve o alanı ne kadar merak ettiğin yazar.
          </p>
        }
      >
        <div className="domain-table" role="table" aria-label="Alanlara göre hatırlama">
          <div className="domain-row head" role="row">
            <span role="columnheader">Alan</span>
            <span role="columnheader">Şu an hatırlama olasılığı</span>
            <span role="columnheader">Son 30 gün</span>
            <span role="columnheader">Merakın</span>
          </div>
          {domains.map((d) => {
            const stars = learned.filter((s) => s.card.domain === d.domain);
            return (
              <div key={d.domain} className="domain-row" role="row">
                <span role="rowheader">
                  {DOMAIN_LABELS[d.domain]}
                  <small>
                    {num(d.total)} karttan {num(stars.length)}
                  </small>
                </span>
                <span role="cell">
                  <RecallAxis target={target}>
                    {stars.map((s) => (
                      <AxisStar
                        key={s.card.id}
                        id={s.card.id}
                        domain={d.domain}
                        recall={recallNow(s, data.scheduler, now)}
                        due={isDue(s, now)}
                        target={target}
                      />
                    ))}
                  </RecallAxis>
                  <span className="sr-only">
                    {stars.length} öğrenilmiş kart, {stars.filter((s) => isDue(s, now)).length} tanesinin vakti gelmiş
                  </span>
                </span>
                <span role="cell" data-label="Son 30 gün">
                  {d.recall30.n ? `${num(d.recall30.success)} / ${num(d.recall30.n)}` : <Blank />}
                </span>
                <span role="cell" data-label="Merakın">
                  {d.curiosity === undefined ? <Blank /> : `${d.curiosity.toFixed(1).replace('.', ',')} / 3`}
                </span>
              </div>
            );
          })}
        </div>
      </Part>

      <Part
        title="Eminken ne kadar haklısın?"
        note={
          <p>
            Okurken gelen “biliyorum” hissi çok yanıltır; cevabı aradıktan sonraki güven daha iyi bir ölçüdür, ama kusursuz
            değil. Burada o güven sonuçla karşılaşır: dolu nokta hatırladığın, boş nokta hatırlamadığın soru.
          </p>
        }
      >
        {cal.every((c) => c.n === 0) ? (
          <p className="muted">Tekrar kartlarında güvenini seçtikçe burası dolacak.</p>
        ) : (
          <>
            <dl className="trust">
              {[...cal].reverse().map((c) => (
                <div key={c.confidence}>
                  <dt>{CONF_LABEL[c.confidence]}</dt>
                  <dd>
                    <AnswerDots answers={answerTrail(data.reviews, c.confidence)} />
                    <span>{c.n ? `${num(c.n)} soruda ${num(c.success)}, ${pct(c.rate)}` : 'henüz seçmedin'}</span>
                  </dd>
                </div>
              ))}
            </dl>
            {sure.n >= 10 && sure.rate !== null && sure.rate < 0.9 && (
              <p>
                “Eminim” dediğin {num(sure.n)} sorunun {num(sure.n - sure.success)} tanesinde yanıldın. O kartlar ertesi gün yeniden
                sorulur.
              </p>
            )}
          </>
        )}
      </Part>

      <Part
        title="Hesap seni tutuyor mu?"
        note={<p>Tekrar süreleri bir tahmine dayanır. Beklenen ile gerçekte olan yakınsa süreler sana uygundur.</p>}
      >
        {model ? (
          <>
            <div className="model" role="img" aria-label={`Beklenen hatırlama ${pct(model.expected)}, gerçekte ${pct(model.actual)}`}>
              <RecallAxis>
                <Mark x={model.expected} className="expected">
                  Beklenen {pct(model.expected)}
                </Mark>
                <Mark x={model.actual} className="actual">
                  Gerçekte {pct(model.actual)}
                </Mark>
              </RecallAxis>
            </div>
            <p>
              {
                {
                  az: `Şimdilik ${num(model.n)} deneme var; bir karşılaştırma için en az ${MODEL_MIN} gerekir.`,
                  iyi: 'Beklenenden iyi hatırlıyorsun. Tekrarlar sık gelirse Ayarlar’da hedef oranı düşürebilirsin.',
                  kotu: 'Beklenenden çok unutuyorsun. Ayarlar’da hedef oranı bir basamak yükseltmek araları kısaltır.',
                  uygun: `${num(model.n)} denemede süreleri değiştirmeyi gerektirecek bir fark çıkmadı.`,
                }[modelVerdict(model)]
              }
            </p>
          </>
        ) : (
          <p className="muted">Bir kartı başka bir gün yeniden gördüğünde burası dolmaya başlayacak.</p>
        )}
      </Part>

      {errors.length > 0 && (
        <Part
          title="Emin olup yanıldıkların"
          note={<p>Doğrusu pekişmezse eski yanlış geri gelir; bu yüzden ertesi gün yoklanırlar.</p>}
        >
          <ul className="mistakes">
            {errors.map((e) => {
              const c = data.byId.get(e.cardId)?.card;
              if (!c) return null;
              return (
                <li key={e.id} className={`d-${c.domain}`}>
                  <p>{c.question}</p>
                  <p>
                    <strong>{c.answer}</strong>
                    {e.typed && <span className="muted">Sen “{e.typed}” demiştin.</span>}
                  </p>
                </li>
              );
            })}
          </ul>
        </Part>
      )}
    </Page>
  );
}

function Blank() {
  return (
    <span className="muted" aria-label="veri yok">
      –
    </span>
  );
}

function Mark({ x, className, children }: { x: number; className: string; children: ReactNode }) {
  return (
    <span className={`mark ${className}${x > 0.6 ? ' left' : ''}`} style={{ '--x': x } as React.CSSProperties}>
      <span>{children}</span>
    </span>
  );
}
