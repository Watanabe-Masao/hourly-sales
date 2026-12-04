// 長押し：0.48秒押し続けると onFire。指が 9px 以上動いたら・スクロールしたら取りやめ。
// パソコンでは右クリックでも開く。長押しのあとのクリックは fired() で見分けて無視する。
import { useEffect, useRef, type RefObject } from 'react';
import { buzz } from './useSwipe';

export function useLongPress(box: RefObject<HTMLElement | null>, selector: string, onFire: (el: HTMLElement) => void) {
  const fireRef = useRef(onFire);
  fireRef.current = onFire;
  const firedAt = useRef(0);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let t: ReturnType<typeof setTimeout> | null = null, t2: ReturnType<typeof setTimeout> | null = null;
    let target: HTMLElement | null = null, x = 0, y = 0;
    const cancel = () => {
      if (t) clearTimeout(t); if (t2) clearTimeout(t2); t = t2 = null;
      target?.classList.remove('lp'); target = null;
    };
    const fire = (tg: HTMLElement) => { firedAt.current = performance.now(); buzz(12); fireRef.current(tg); };
    const down = (e: PointerEvent) => {
      cancel();
      if (e.button > 0) return;
      const tg = (e.target as HTMLElement).closest(selector) as HTMLElement | null;
      if (!tg || (e.target as HTMLElement).closest('.ck2')) return;
      target = tg; x = e.clientX; y = e.clientY;
      t2 = setTimeout(() => target?.classList.add('lp'), 150);
      t = setTimeout(() => { const g = target; cancel(); if (g) fire(g); }, 480);
    };
    const move = (e: PointerEvent) => { if (t && Math.hypot(e.clientX - x, e.clientY - y) > 9) cancel(); };
    const ctx = (e: MouseEvent) => {
      const tg = (e.target as HTMLElement).closest(selector) as HTMLElement | null;
      if (!tg) return;
      e.preventDefault(); cancel(); fire(tg);
    };
    el.addEventListener('pointerdown', down);
    document.addEventListener('pointermove', move, { passive: true });
    document.addEventListener('pointerup', cancel);
    document.addEventListener('pointercancel', cancel);
    el.addEventListener('scroll', cancel, { passive: true, capture: true });
    el.addEventListener('contextmenu', ctx);
    return () => {
      cancel();
      el.removeEventListener('pointerdown', down);
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', cancel);
      document.removeEventListener('pointercancel', cancel);
      el.removeEventListener('scroll', cancel, { capture: true });
      el.removeEventListener('contextmenu', ctx);
    };
  }, [box, selector]);
  return { fired: () => performance.now() - firedAt.current < 700 };
}
