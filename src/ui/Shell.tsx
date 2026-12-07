// 重なり画面の共通の枠（グラフと内訳・売り切れ・日×時間帯・期間と時間帯）
import { createContext, useContext, useEffect, useRef, type CSSProperties, type ReactNode } from 'react';

/** 指定（店舗〜表示）の画面は、下からではなく左から出す引き出しの形にする。anim は引き出しを開いたときだけ滑らせる */
export const SideCtx = createContext<{ side: boolean; anim?: boolean }>({ side: false });
/**
 * 通常の画面として出す（グラフと内訳・売り切れ・日×時間帯）：重ねずに表の場所に出し、上の見出しと並び（≡ の指定）はそのまま使える。
 * 枠の中に閉じ込めない（フォーカスを閉じ込めない・後ろをスクロールできなくしない・Escape で閉じない）
 */
export const PageCtx = createContext(false);
/**
 * 通常の画面の ‹ と × の役割：‹＝ひとつ戻る（端末の「戻る」と同じ）、×＝すべて閉じて表に戻る。
 * 画面の中に出す選択（商品を選ぶなど）には渡さない（そちらの × は、その選択を閉じるだけ）
 */
export const PageNavCtx = createContext<{ back: () => void; exit: () => void; /** 下の切り替えがあり、戻る先が表だけのとき：‹ と × は出さない（下の「表」で戻れる） */ bare?: boolean } | null>(null);

/** 重なり画面の枠：開いたらパネルへフォーカス、閉じたら元へ戻す。Escape で閉じる。Tab はパネルの中だけを回る */
export function Shell({ titleId, title, sub, onClose, onBack, foot, busy, low, children }: {
  titleId: string; title: ReactNode; sub: ReactNode; onClose: () => void; onBack?: () => void; foot?: ReactNode; busy?: boolean;
  /** 下から出る低いシート：後ろを暗くしない（後ろの表が見えたまま、選ぶたびに変わるのを見られる）。引き出し・通常の画面の中でも、この形で出す */ low?: boolean;
  children: ReactNode;
}) {
  const pn = useRef<HTMLDivElement>(null);
  const sd0 = useContext(SideCtx);
  const sd = low ? { side: false, anim: false } : sd0;
  const page = useContext(PageCtx) && !low;
  const nav = useContext(PageNavCtx);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    pn.current?.focus({ preventScroll: page });
    if (page) { window.scrollTo(0, 0); return; }
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); closeRef.current(); return; }
      if (e.key !== 'Tab' || !pn.current) return;
      const f = [...pn.current.querySelectorAll<HTMLElement>('button:not([disabled]),input,[tabindex="0"],summary')];
      if (!f.length) return;
      const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', k);
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', k); document.body.style.overflow = ''; prev?.focus?.(); };
  }, []);
  if (page)
    return (
      <section className="pg" aria-labelledby={titleId} tabIndex={-1} ref={pn}>
        <div className="shh pgh">
          {(onBack || (nav && !nav.bare)) && <button className="ib" aria-label="ひとつ戻る" onClick={onBack ?? nav!.back}>‹</button>}
          <div className="tt">{title}<small>{sub}</small></div>
          {!nav?.bare && <button className="ib" onClick={nav ? nav.exit : onClose} aria-label="閉じて表に戻る">×</button>}
        </div>
        <PageNavCtx.Provider value={null}><div className={'shb' + (busy ? ' busy' : '')}>{children}</div></PageNavCtx.Provider>
        {foot}
      </section>
    );
  return (
    // 引き出しは上の並び（≡ のある段）の下から出す。上の並びは見えたまま・押せるまま（≡ でまた閉じられる）
    <div className={'sh on' + (low ? ' low' : '') + (sd.side ? ' side' : '') + (sd.side && sd.anim ? ' anim' : '')}
      style={sd.side ? ({ '--dtop': `${Math.max(0, Math.round(document.querySelector('.nav, .top2')?.getBoundingClientRect().bottom ?? 0))}px` } as CSSProperties) : undefined}>
      <div className="bd" onClick={onClose} />
      <div className="pn cpn" role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} ref={pn}>
        <div className="shh">
          {onBack && <button className="ib" aria-label="ひとつ戻る" onClick={onBack}>‹</button>}
          <div className="tt">{title}<small>{sub}</small></div>
          <button className="ib" onClick={onClose} aria-label="閉じる">×</button>
        </div>
        <div className={'shb' + (busy ? ' busy' : '')}>{children}</div>
        {foot}
      </div>
    </div>
  );
}

