// 重なり画面の共通の枠（グラフと内訳・売り切れ・日×時間帯・期間と時間帯）
import { useEffect, useRef, type ReactNode } from 'react';

/** 重なり画面の枠：開いたらパネルへフォーカス、閉じたら元へ戻す。Escape で閉じる。Tab はパネルの中だけを回る */
export function Shell({ titleId, title, sub, onClose, onBack, foot, busy, children }: {
  titleId: string; title: ReactNode; sub: ReactNode; onClose: () => void; onBack?: () => void; foot?: ReactNode; busy?: boolean; children: ReactNode;
}) {
  const pn = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    pn.current?.focus();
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
  return (
    <div className="sh on">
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

