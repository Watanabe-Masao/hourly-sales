// 名前の列を横にスワイプ：
//  ・右へ → 集計から外すチェックが現れる（チェックの表示）／チェック表示中に左へ → チェックを閉じる
//  ・左へ → 同じ単品をまとめるチェックが現れる（名前の右）／その表示中に右へ → 閉じる
//  ・外した行を左へ → その行を集計に戻す（こちらが先）
// 指について名前が動く。チェックの四角がすっかり見えたところ（SWTH）で色が付いて小さく震え、そこで離せば決まる。
// 速く払ったときも決まる。前は 60px 引かないと決まらず、名前の列の幅に対して遠すぎた（ゆっくり引くと戻ってしまった）
import { useEffect, useRef } from 'react';

const SWMAX = 64, SWTH = 34;
export const buzz = (ms = 8) => { try { navigator.vibrate?.(ms); } catch { /* 振動できない端末は無視 */ } };

type Opts = {
  chk: boolean;
  setChk: (on: boolean) => void;
  /** 同じ単品をまとめるチェックの表示 */
  mg: boolean;
  setMg: (on: boolean) => void;
  /** 自分で外した行（左へスワイプで戻せる） */
  ownEx: (key: string) => boolean;
  restore: (key: string) => void;
};

export function useSwipe(tbRef: React.RefObject<HTMLTableElement | null>, opts: Opts) {
  const o = useRef(opts);
  o.current = opts;
  /** スワイプした直後のクリックは無視する */
  const swallow = useRef(0);

  useEffect(() => {
    const tb = tbRef.current;
    if (!tb) return;
    type S = { x: number; y: number; on: boolean; row: boolean; /** 表のスワイプの向き：1＝右、-1＝左 */ dir: 1 | -1; dx: number; t: number; vx: number; lx: number; lt: number; armd: boolean; tr?: HTMLElement; key?: string };
    let sw: S | null = null;
    const rb = (v: number) => (v <= SWMAX ? v : SWMAX + (v - SWMAX) * 0.25);
    const setTable = (dx: number) => {
      const arm = Math.abs(dx) >= SWTH;
      tb.style.setProperty('--sw', dx + 'px');
      tb.style.setProperty('--swo', Math.min(1, Math.abs(dx) / SWTH).toFixed(2));
      tb.style.setProperty('--swn', (dx / SWMAX).toFixed(2));
      tb.classList.toggle('arm', arm);
    };
    const setRow = (tr: HTMLElement, dx: number) => {
      tr.style.setProperty('--sw', dx + 'px');
      tr.style.setProperty('--swo', Math.min(1, Math.abs(dx) / SWTH).toFixed(2));
      tr.classList.toggle('arm', dx <= -SWTH);
    };
    const endTable = (commit: boolean) => {
      if (commit) { setTable(0); tb.classList.remove('swg', 'swl', 'swr', 'arm'); return; }
      tb.classList.add('swr'); setTable(0);
      setTimeout(() => tb.classList.remove('swg', 'swl', 'swr', 'arm'), 180);
    };

    const down = (e: PointerEvent) => {
      const td = (e.target as HTMLElement).closest('tbody td.nm');
      if (!td || (e.target as HTMLElement).closest('.ck2')) { sw = null; return; }
      const tr = td.closest('tr') as HTMLElement;
      if (!tr.dataset.key) { sw = null; return; }
      const now = performance.now();
      sw = { x: e.clientX, y: e.clientY, on: false, row: false, dir: 1, dx: 0, t: now, vx: 0, lx: e.clientX, lt: now, armd: false };
      if (!o.current.chk && !o.current.mg && o.current.ownEx(tr.dataset.key)) { sw.tr = tr; sw.key = tr.dataset.key; }
    };
    const move = (e: PointerEvent) => {
      if (!sw) return;
      const dx = e.clientX - sw.x, dy = e.clientY - sw.y;
      if (!sw.on) {
        if (Math.abs(dy) > 18 && Math.abs(dy) > Math.abs(dx) * 1.7) { sw = null; return; }
        const horiz = Math.abs(dx) > 10 && Math.abs(dx) * 1.7 >= Math.abs(dy);
        if (horiz && sw.tr && dx < 0) { sw.on = true; sw.row = true; sw.tr.classList.remove('rwr'); sw.tr.classList.add('rwg'); }
        // 開いていなければ：右＝外すチェック、左＝まとめるチェック。開いていれば：開いたときと逆の向きで閉じる
        else if (horiz && (o.current.chk ? dx < 0 : o.current.mg ? dx > 0 : true)) {
          sw.on = true; sw.dir = dx > 0 ? 1 : -1;
          tb.classList.remove('swr'); tb.classList.add('swg'); tb.classList.toggle('swl', sw.dir < 0);
        }
        else return;
      }
      const now = performance.now();
      if (now > sw.lt) { sw.vx = (e.clientX - sw.lx) / (now - sw.lt); sw.lx = e.clientX; sw.lt = now; }
      if (sw.row) {
        sw.dx = -rb(Math.max(0, -dx));
        const a = sw.dx <= -SWTH; if (a && !sw.armd) buzz(); sw.armd = a;
        setRow(sw.tr!, sw.dx); return;
      }
      sw.dx = sw.dir < 0 ? -rb(Math.max(0, -dx)) : rb(Math.max(0, dx));
      const arm = Math.abs(sw.dx) >= SWTH;
      if (arm && !sw.armd) buzz(); sw.armd = arm;
      setTable(sw.dx);
    };
    const up = () => {
      if (!sw) return;
      const w = sw; sw = null;
      if (!w.on) return;
      swallow.current = performance.now() + 400;
      const dt = Math.max(16, performance.now() - w.t), av = w.dx / dt;
      if (Math.abs(av) > Math.abs(w.vx)) w.vx = av;
      if (w.row) {
        const tr = w.tr!;
        const go = w.dx <= -SWTH || (w.vx < -0.5 && w.dx <= -32);
        if (go) { setRow(tr, 0); tr.classList.remove('rwg', 'arm'); buzz(); o.current.restore(w.key!); return; }
        tr.classList.add('rwr'); setRow(tr, 0);
        setTimeout(() => tr.classList.remove('rwg', 'rwr', 'arm'), 180);
        return;
      }
      const { chk, mg } = o.current;
      const fl = Math.abs(w.vx) > 0.4 && Math.abs(w.dx) >= 18 && Math.sign(w.vx) === w.dir;
      const go = fl || Math.abs(w.dx) >= SWTH;
      endTable(go);
      if (!go) return;
      if (chk) o.current.setChk(false);
      else if (mg) o.current.setMg(false);
      else if (w.dir > 0) o.current.setChk(true);
      else o.current.setMg(true);
    };
    const cancel = () => {
      if (sw?.on) {
        if (sw.row && sw.tr) { setRow(sw.tr, 0); sw.tr.classList.remove('rwg', 'arm'); }
        else endTable(false);
      }
      sw = null;
    };
    tb.addEventListener('pointerdown', down);
    document.addEventListener('pointermove', move, { passive: true });
    document.addEventListener('pointerup', up);
    document.addEventListener('pointercancel', cancel);
    return () => {
      tb.removeEventListener('pointerdown', down);
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', up);
      document.removeEventListener('pointercancel', cancel);
    };
  }, [tbRef]);

  return { swallowed: () => performance.now() < swallow.current };
}

/**
 * 右の表を端より先へ引いたとき：数字の列が少しだけついて来て戻る＋境目にうっすら影。
 * 「これ以上は行けません」の合図（光る線は使わない）。
 */
export function useEdgeCue(wrapRef: React.RefObject<HTMLElement | null>, tbRef: React.RefObject<HTMLTableElement | null>) {
  useEffect(() => {
    const w = wrapRef.current, tb = tbRef.current;
    if (!w || !tb) return;
    const shL = document.createElement('div'), shR = document.createElement('div');
    shL.className = 'ovsh l'; shR.className = 'ovsh r';
    shL.setAttribute('aria-hidden', 'true'); shR.setAttribute('aria-hidden', 'true');
    document.body.append(shL, shR);
    let ov: { x: number; y: number; lx: number; p: number; h: boolean | null; side: number } | null = null;
    const set = (side: number, p: number) => {
      const sh = side > 0 ? shL : shR, r = w.getBoundingClientRect(), th = tb.querySelector('thead th.nm');
      const off = 14 * (1 - Math.exp(-p / 70));
      tb.classList.remove('ovb'); tb.classList.add('ovs'); tb.style.setProperty('--ov', (side * off).toFixed(1) + 'px');
      const x = side > 0 ? (th ? th.getBoundingClientRect().right : r.left) : r.right - 28;
      sh.style.left = x + 'px'; sh.style.top = Math.max(r.top, 0) + 'px';
      sh.style.height = Math.min(r.height, innerHeight - Math.max(r.top, 0)) + 'px';
      sh.style.transition = 'none'; sh.style.opacity = Math.min(1, p / 45).toFixed(2);
    };
    const end = () => {
      tb.classList.add('ovb'); tb.style.setProperty('--ov', '0px');
      [shL, shR].forEach((s) => { s.style.transition = ''; s.style.opacity = '0'; });
      setTimeout(() => tb.classList.remove('ovs', 'ovb'), 380);
    };
    const ts = (e: TouchEvent) => {
      const t = e.touches[0];
      if (e.touches.length !== 1 || (e.target as HTMLElement).closest('td.nm,th.nm')) { ov = null; return; }
      ov = { x: t.clientX, y: t.clientY, lx: t.clientX, p: 0, h: null, side: 0 };
    };
    const tm = (e: TouchEvent) => {
      if (!ov) return;
      const t = e.touches[0], dx = t.clientX - ov.x, dy = t.clientY - ov.y;
      if (ov.h === null && (Math.abs(dx) > 6 || Math.abs(dy) > 6)) ov.h = Math.abs(dx) > Math.abs(dy);
      if (!ov.h) { ov.lx = t.clientX; return; }
      const d = t.clientX - ov.lx; ov.lx = t.clientX;
      const max = w.scrollWidth - w.clientWidth, atL = w.scrollLeft <= 0, atR = w.scrollLeft >= max - 1;
      if (ov.p === 0) { if (atL && d > 0) ov.side = 1; else if (atR && d < 0 && max > 0) ov.side = -1; else return; }
      ov.p = Math.max(0, ov.p + d * ov.side);
      if (ov.p > 0) { e.preventDefault(); set(ov.side, ov.p); } else end();
    };
    const te = () => { if (ov && ov.p > 0) end(); ov = null; };
    w.addEventListener('touchstart', ts, { passive: true });
    w.addEventListener('touchmove', tm, { passive: false });
    w.addEventListener('touchend', te, { passive: true });
    w.addEventListener('touchcancel', te, { passive: true });
    return () => {
      w.removeEventListener('touchstart', ts); w.removeEventListener('touchmove', tm);
      w.removeEventListener('touchend', te); w.removeEventListener('touchcancel', te);
      shL.remove(); shR.remove();
    };
  }, [wrapRef, tbRef]);
}
