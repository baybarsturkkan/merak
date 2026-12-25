import { isCalm } from './motion';

/** Ekranın dışında kalan öğeyi görünür yere getirir; hareketi azaltılmış cihazda kaydırmadan */
export function bringIntoView(el: Element | null | undefined, block: ScrollLogicalPosition = 'nearest'): void {
  el?.scrollIntoView({ block, behavior: isCalm() ? 'instant' : 'smooth' });
}

/** Klavyeyle durulan yerler. Yazı kutuları yok: telefonda klavye kendiliğinden açılmasın */
const STOPS = 'a[href], button:not(:disabled, .skip), summary, [tabindex="0"]';

/** Odağı taşır; başlık ya da cevap gibi sekmeyle ulaşılmayan bir öğe de olabilir */
export function land(el: HTMLElement): void {
  if (el.tabIndex < 0) el.tabIndex = -1;
  el.focus({ preventScroll: true });
}

/** Ekran değişince odak yeni ekranın başına geçer: ekran okuyucu nereye gelindiğini söyler */
export function focusHeading(): void {
  const main = document.querySelector<HTMLElement>('main');
  const target = ['[data-start]', 'h1', 'p'].map((q) => main?.querySelector<HTMLElement>(q)).find(Boolean) ?? main;
  if (target) land(target);
}

const within = (roots: readonly HTMLElement[], query: string): HTMLElement[] =>
  roots
    .flatMap((el) => [...(el.matches(query) ? [el] : []), ...el.querySelectorAll<HTMLElement>(query)])
    .filter((el) => el.getClientRects().length > 0);

const live = (n: Node | null | undefined): n is HTMLElement => n instanceof HTMLElement && n.isConnected;

/**
 * Basılan düğme ekrandan kalkınca tarayıcı odağı sayfanın başına atar: klavyeyle gezen yerini kaybeder.
 * Burada odak, kaybolanın yerine gelene geçer: `data-focus` ile işaretlenene, başlığa, ilk düğmeye ya da
 * yazının kendisine. Yerine bir şey gelmediyse sıradaki komşuya, o da yoksa bölümün başlığına.
 */
export function keepFocus(): () => void {
  /** Odaktaki öğe ve onu saranlar, içten dışa */
  let path: Element[] = [];
  const onIn = (e: FocusEvent) => {
    path = [];
    for (let el = e.target as Element | null; el; el = el.parentElement) path.push(el);
  };
  // Boşluğa tıklayıp odağı bırakanın peşinden gidilmez. Öğe kaldırılırken de bu olay gelebilir, o yüzden sonra bakılır
  const onOut = (e: FocusEvent) => {
    const el = e.target as Element;
    if (e.relatedTarget) return;
    queueMicrotask(() => {
      if (path[0] === el && el.isConnected && document.activeElement !== el) path = [];
    });
  };
  const mo = new MutationObserver((records) => {
    if (!path.length || path[0].isConnected || document.activeElement !== document.body) return;
    const home = path.find((el) => el.isConnected) ?? document.body;
    const gone = path[path.indexOf(home) - 1];
    path = [];
    const added = records.flatMap((r) => [...r.addedNodes]).filter(live);
    // Bütün ekran değişti (çalışmaya geçildi, cihaz bağlandı): yeni ekranın başına
    if (within(added, 'main').length) return focusHeading();
    const inPlace = added.filter((el) => el.parentElement === home);
    const cut = records.find((r) => [...r.removedNodes].includes(gone));
    const target =
      within(added, '[data-focus]')[0] ??
      within(inPlace, '[data-start], h1')[0] ??
      within(inPlace, STOPS)[0] ??
      inPlace[0] ??
      (live(cut?.nextSibling) ? within([cut.nextSibling], STOPS)[0] : undefined) ??
      (live(cut?.previousSibling) ? within([cut.previousSibling], STOPS).at(-1) : undefined) ??
      home.querySelector<HTMLElement>('h1, h2, h3') ??
      (home as HTMLElement);
    land(target);
  });
  document.addEventListener('focusin', onIn);
  document.addEventListener('focusout', onOut);
  mo.observe(document.body, { childList: true, subtree: true });
  return () => {
    document.removeEventListener('focusin', onIn);
    document.removeEventListener('focusout', onOut);
    mo.disconnect();
  };
}
