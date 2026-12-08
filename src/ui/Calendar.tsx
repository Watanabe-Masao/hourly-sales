// 期間と時間帯を選ぶ：カレンダー（日ごとの売上の棒・店の明細が無い日）と、時間帯のスライダー（時間ごとの売上の棒）。
// 選んだらすぐ表に反映する（× はただ閉じる）。閉じたときに、変えた内容を「元に戻す」つきで知らせる。
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useTarget } from './target';
import { useSql } from '../data/useSql';
import { useApp } from '../state/store';
import { effectiveEx } from '../lib/agg';
import { presets, hourLabel } from '../lib/period';
import { sameSpec, selLabel, selOfSpec, selOfView, selRange, type DateSelection } from '../lib/datesel';
import { inList } from '../lib/sql';
import { exWhere, nodeWhere, type Node } from '../lib/scope';
import { DAY_LABEL, dayState } from '../lib/coverage';
import { fmtInt } from '../lib/fmt';
import { Shell } from './Shell';
import { toast } from './toast';
import { buzz } from './useSwipe';
import type { Dataset } from '../data/importer';
import { SqlNote } from './SqlNote';
import { selWhere } from '../lib/cond';

export type CalTab = 'd' | 'h';
const WD = ['日', '月', '火', '水', '木', '金', '土'];
// 書き方は表示（hourLabel）と同じ「終わりの時刻」でそろえる：12〜17時＝12時台〜16時台
const HPRE: [string, string][] = [['all', '終日'], ['am', '〜12時'], ['pm', '12〜17時'], ['ev', '17時〜']];

export function Calendar({ tab: tab0, onClose }: { tab: CalTab; onClose: () => void }) {
  const ds = useApp((s) => s.ds)!;
  const tg = useTarget();
  const { v, set } = tg;
  const titleId = useId();
  // 選んだらすぐ表に反映する（× はただ閉じる）。開いたときの指定を覚えておき、閉じるときに「元に戻す」を出す
  const v0 = useRef(v);
  const hs = ds.hours;
  // 画面の中の今の選択は、期間の正本（DateSelection）そのもの。取得できた日の端から範囲を組み立て直さない（UI75b-02・INV-D04）
  const [tab] = useState<CalTab>(tab0);
  const [sel, setSel] = useState<DateSelection>(() => selOfView(ds, v));
  const p = presets(ds).some((x) => x.key === sel.spec.period) ? sel.spec.period : 'custom';
  const [h1, setH1] = useState(v.h1 ?? hs[0]);
  const [h2, setH2] = useState(v.h2 ?? hs[hs.length - 1]);
  /** いま選んでいる日のうち、取得できた日（時間ごとの参考の集計に使う）。とびとびの日は、とびとびのまま（UI69-03） */
  const days = sel.dates;
  const x = Math.min(h1, h2), y = Math.max(h1, h2);
  const allDay = x === hs[0] && y === hs[hs.length - 1];

  // 月ごとのまとまり。取り込んだ月と、指定した月（データが無い月も）を並べる
  const months = useMemo(() => {
    const keys = [...new Set([...ds.dates.map((d) => d.ymd.slice(0, 7)), ...sel.calendar.map((y) => y.slice(0, 7))])].sort();
    const idx = new Map(ds.dates.map((d, i) => [d.ymd, i]));
    return keys.map((key) => {
      const first = new Date(+key.slice(0, 4), +key.slice(5, 7) - 1, 1);
      const last = new Date(+key.slice(0, 4), +key.slice(5, 7), 0).getDate();
      const days = new Map<number, number>();
      for (let d = 1; d <= last; d++) { const i = idx.get(`${key}-${String(d).padStart(2, '0')}`); if (i != null) days.set(d, i); }
      return { key, m: +key.slice(5, 7), lead: first.getDay(), days, max: last };
    });
  }, [ds, sel.calendar]);

  // 日ごと・時間ごとの売上（今の店・階層・除外で）
  const node: Node | null = v.path.length ? [v.path.length - 1, v.path[v.path.length - 1]] : null;
  const base = [...(v.store >= 0 ? [`store = ${v.store | 0}`] : []), ...(node ? nodeWhere(node) : []), ...selWhere(v.sel), ...exWhere(ds, effectiveEx(ds, v))];
  const dq = useSql([`SELECT d, sum(a)::DOUBLE AS a FROM facts ${base.length ? 'WHERE ' + base.join(' AND ') : ''} GROUP BY 1`],
    ([r]) => ({ day: new Map(r.map((z) => [Number(z.d), Number(z.a)])) }));
  // 店の明細が無い日（記録なし・未取込）。休業かどうかは分からないので「休」とは言わない
  const off = (i: number) => { const st = dayState(ds, v.store, i); return st === 'rec' ? null : DAY_LABEL[st]; };
  const hq = useSql([`SELECT h, sum(a)::DOUBLE AS a FROM facts WHERE ${['d IN ' + inList(days), ...base].join(' AND ')} GROUP BY 1`],
    ([r]) => new Map(r.map((z) => [Number(z.h), Number(z.a)])));
  const dmax = Math.max(1, ...(dq.data ? [...dq.data.day.values()] : [1]));

  const pickPreset = (k: string) => { const ns = selOfSpec(ds, { period: k, from: 0, to: 0 }); setSel(ns); set(ns.spec); };
  /** 日を選んだ（暦の日。lo＝hi なら1日）。範囲は暦の日で持つ（データの番号に頼らない。UI75-08） */
  const pickDays = (lo: string, hi: string) => { const ns = selRange(ds, lo, hi); setSel(ns); set(ns.spec); };
  const pickH = (k: string) => {
    const r: Record<string, [number, number]> = { all: [hs[0], hs[hs.length - 1]], am: [hs[0], 11], pm: [12, 16], ev: [17, hs[hs.length - 1]] };
    setH1(r[k][0]); setH2(r[k][1]);
  };
  const hpre = HPRE.find(([k]) => { const r: Record<string, [number, number]> = { all: [hs[0], hs[hs.length - 1]], am: [hs[0], 11], pm: [12, 16], ev: [17, hs[hs.length - 1]] }; return r[k][0] === x && r[k][1] === y; })?.[0] ?? '';

  // 見出し・日数は正本から：対象の日数（暦）と、取得できた日数を分けて出す（INV-D01）
  const dTxt = selLabel(ds, sel);
  const nTxt = sel.missing.length ? `対象${sel.calendar.length}日（取得${sel.dates.length}日）` : `${sel.calendar.length}日間`;
  const hTxt = allDay ? '終日' : hourLabel(x, y);
  // 時間帯は、つまみを止めてから少し待って反映する（動かしている間じゅう集計し直さない）
  const nh1 = allDay ? null : x, nh2 = allDay ? null : y;
  useEffect(() => {
    if (tab !== 'h' || (nh1 === v.h1 && nh2 === v.h2)) return;
    const tm = setTimeout(() => set({ h1: nh1, h2: nh2 }), 350);
    return () => clearTimeout(tm);
  }, [tab, nh1, nh2]); // eslint-disable-line react-hooks/exhaustive-deps
  const close = () => {
    const o = v0.current;
    if (tab === 'h' && (nh1 !== v.h1 || nh2 !== v.h2)) set({ h1: nh1, h2: nh2 }); // 待っている途中で閉じても反映する
    onClose();
    const same = (tab === 'h' || sameSpec(sel, selOfView(ds, o))) && (tab === 'd' || (nh1 === o.h1 && nh2 === o.h2));
    if (!same) toast(`${tab === 'd' ? dTxt : hTxt}にしました`, () => { set({ period: o.period, from: o.from, to: o.to, h1: o.h1, h2: o.h2 }); toast('元に戻しました'); });
  };

  return (
    <Shell titleId={titleId} title={<b id={titleId}>{tab === 'd' ? '日付' : '時間帯'}</b>} sub={`${tab === 'd' ? `${dTxt}・${nTxt}` : hTxt}`} onClose={close}>
      {/* 日付と時間帯は指定の②・③で別々に開くので、ここで切り替えるボタンは置かない */}
      {tab === 'd' ? (
        <>
          <div className="opts">{presets(ds).map((z) => <button key={z.key} aria-pressed={p === z.key} onClick={() => pickPreset(z.key)}>{z.label}</button>)}</div>
          <SqlNote q={dq} what="日ごとの売上の集計" />
            <Days ds={ds} months={months} sel={sel} day={dq.data?.day ?? null} off={off} dmax={dmax} onPick={pickDays} onMonth={(k) => pickPreset(`m:${k}`)} />
        </>
      ) : (
        <>
          <div className="opts">{HPRE.map(([k, l]) => <button key={k} aria-pressed={hpre === k} onClick={() => pickH(k)}>{l}</button>)}</div>
          <SqlNote q={hq} what="時間ごとの売上の集計" />
          <HourSlider hs={hs} vals={hs.map((h) => hq.data?.get(h) || 0)} x={x} y={y} onChange={(p1, p2) => { setH1(p1); setH2(p2); }} />
        </>
      )}
    </Shell>
  );
}

type Month = { key: string; m: number; lead: number; days: Map<number, number>; max: number };

/**
 * 月を縦に続けて並べる（月をまたぐ範囲も1回で選べる）。
 *  ・タップ＝その1日　・横になぞる＝範囲（なぞり始めたら、そのまま上下の週へも伸ばせる。縦に動かし始めたらスクロール）
 *  ・「範囲を選ぶ」を押すと、はじめの日 → おわりの日 の2回のタップで範囲（なぞらなくても選べるように。なぞる操作だけに頼らない）
 *  ・Shift を押しながら選ぶと、はじめの日からそこまでの範囲（キーボード・マウス用）
 */
function Days({ ds, months, sel, day, off: offOf, dmax, onPick, onMonth }: {
  /** 月の見出しを押したら、その月を選ぶ（課題7） */ onMonth?: (key: string) => void;
  ds: Dataset; months: Month[]; /** いまの指定（正本）。塗る日・はじめ・おわりはここから（INV-D04） */ sel: DateSelection; day: Map<number, number> | null; off: (i: number) => string | null; dmax: number; onPick: (lo: string, hi: string) => void;
}) {
  // 暦の日（YYYY-MM-DD）で扱う。データに無い日も、指定の範囲の中なら塗る
  const inSel = useMemo(() => new Set(sel.calendar), [sel.calendar]);
  const starts = new Set(sel.span.map((x) => x.from)), ends = new Set(sel.span.map((x) => x.to));
  const a = sel.calendar[0] ?? '', b = sel.calendar[sel.calendar.length - 1] ?? '';
  const md = (y: string) => `${+y.slice(5, 7)}/${+y.slice(8, 10)}`;
  const nDays = (lo: string, hi: string) => Math.round((Date.parse(hi) - Date.parse(lo)) / 864e5) + 1;
  const box = useRef<HTMLDivElement>(null);
  const [pv, setPv] = useState<[string, string] | null>(null); // なぞっている途中の範囲
  const g = useRef<{ i0: string; x: number; y: number; on: boolean; id: number } | null>(null);
  const dragged = useRef(false);
  // 2回のタップで範囲を選ぶ：on＝選んでいる途中、from＝はじめの日（まだなら null）
  const [rg, setRg] = useState<{ on: boolean; from: string | null }>({ on: false, from: null });
  // 開いたとき、選んでいる日が見える位置へ
  useEffect(() => { box.current?.querySelector(`[data-y="${a}"]`)?.scrollIntoView({ block: 'center' }); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const at = (x: number, y: number) => {
    const el = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-i]');
    return el && box.current?.contains(el) ? el.dataset.y! : null;
  };
  const down = (e: React.PointerEvent) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-i]');
    if (!el || (e.pointerType === 'mouse' && e.button !== 0)) return;
    g.current = { i0: el.dataset.y!, x: e.clientX, y: e.clientY, on: false, id: e.pointerId };
    dragged.current = false;
  };
  const move = (e: React.PointerEvent) => {
    const s = g.current;
    if (!s) return;
    if (!s.on) {
      const dx = Math.abs(e.clientX - s.x), dy = Math.abs(e.clientY - s.y);
      if (dy > 10 && dy > dx) { g.current = null; return; } // 縦に動かし始めたらスクロール
      if (dx < 8) return;
      s.on = true; dragged.current = true;
      try { box.current?.setPointerCapture(s.id); } catch { /* 取れなくても続ける */ }
      buzz();
      setPv([s.i0, s.i0]);
    }
    const i = at(e.clientX, e.clientY);
    if (i == null) return;
    const lo = s.i0 <= i ? s.i0 : i, hi = s.i0 <= i ? i : s.i0;
    setPv((p) => (p && p[0] === lo && p[1] === hi ? p : [lo, hi]));
  };
  const end = (commit: boolean) => {
    const s = g.current;
    g.current = null;
    if (commit && s?.on && pv) onPick(pv[0], pv[1]);
    setPv(null);
    setTimeout(() => { dragged.current = false; }, 60); // なぞった直後のタップ扱いを捨てる
  };
  const lo = pv ? pv[0] : rg.from ?? a, hi = pv ? pv[1] : rg.from ?? b;
  const tap = (y: string, shift: boolean) => {
    if (rg.on) {
      if (rg.from == null) { setRg({ on: true, from: y }); return; }
      onPick(rg.from, y); setRg({ on: false, from: null }); return;
    }
    if (shift && a) onPick(a, y); else onPick(y, y);
  };
  return (
    <>
      <div className="calr">
        <p className="hint calh" aria-live="polite">{pv ? `${md(lo)}${lo === hi ? '' : `〜${md(hi)}・${nDays(lo, hi)}日間`}`
          : rg.on ? (rg.from == null ? 'はじめの日をタップしてください' : `${md(rg.from)}から。おわりの日をタップしてください`)
          : 'タップで1日。横になぞると範囲（そのまま上下の週へも）'}</p>
        <button aria-pressed={rg.on} onClick={() => setRg(rg.on ? { on: false, from: null } : { on: true, from: null })}>{rg.on ? 'やめる' : '範囲を選ぶ'}</button>
      </div>
      <div className="calb" ref={box} onPointerDown={down} onPointerMove={move} onPointerUp={() => end(true)} onPointerCancel={() => end(false)}>
        {months.map((mo) => (
          <section key={mo.key} className="cal">
            <h4 className="calt">{onMonth ? <button className="calm" aria-pressed={sel.spec.period === `m:${mo.key}`} onPointerDown={(e) => e.stopPropagation()} onClick={() => onMonth(mo.key)}>{mo.key.slice(0, 4)}年{mo.m}月<small>この月を選ぶ</small></button> : `${mo.key.slice(0, 4)}年${mo.m}月`}</h4>
            <div className="calg">
              {WD.map((w, k) => <span key={w} className={'wd' + (k === 0 ? ' su' : k === 6 ? ' sa' : '')}>{w}</span>)}
              {Array.from({ length: mo.lead }, (_, k) => <span key={'l' + k} />)}
              {Array.from({ length: mo.max }, (_, k) => {
                const d = k + 1, i = mo.days.get(d), w = (mo.lead + k) % 7, y = `${mo.key}-${String(d).padStart(2, '0')}`;
                // 選んでいる途中（なぞる・2回のタップ）はその範囲、そうでなければ正本の分析の範囲を塗る
                const live = !!pv || rg.from != null;
                const inr = live ? y >= lo && y <= hi : inSel.has(y);
                const st = live ? y === lo : !sel.picked && starts.has(y), en = live ? y === hi : !sel.picked && ends.has(y);
                const wc = w === 0 ? 'su' : w === 6 ? 'sa' : '';
                // 取り込んでいない日：選べないが、指定の範囲の中なら塗る（対象に入っていることが見える）
                if (i == null) return <button key={d} data-y={y} className={['d', 'na', wc, inr ? 'in' : '', st ? 'st' : '', en ? 'en' : ''].filter(Boolean).join(' ')} disabled aria-label={`${md(y)} 未取込${inr ? '（指定の範囲の中）' : ''}`}><b>{d}</b>{inr && <small>未</small>}</button>;
                const offL = offOf(i), off = !!offL;
                const val = day?.get(i) || 0;
                const cls = ['d', wc, inr ? 'in' : '', st ? 'st' : '', en ? 'en' : ''].filter(Boolean).join(' ');
                return (
                  <button key={d} data-i={i} data-y={y} className={cls} aria-disabled={off || undefined} aria-pressed={inr} aria-label={`${ds.dates[i].label}${off ? ` ${offL}` : ` ${fmtInt(val / 1000)}千円`}`}
                    onClick={(e) => { if (dragged.current || off) return; tap(y, e.shiftKey); }}>
                    <b>{d}</b>{off ? <small>{offL === '記録なし' ? 'なし' : '未'}</small> : <i style={{ width: `${Math.round(6 + (18 * val) / dmax)}px` }} />}
                  </button>
                );
              })}
            </div>
          </section>
        ))}
      </div>
    </>
  );
}

/** 時間帯のスライダー：両端のつまみをドラッグ。棒は時間ごとの売上、選んだ範囲の割合を出す */
function HourSlider({ hs, vals, x, y, onChange }: { hs: number[]; vals: number[]; x: number; y: number; onChange: (a: number, b: number) => void }) {
  const N = hs.length, ia = hs.indexOf(x), ib = hs.indexOf(y);
  const track = useRef<HTMLDivElement>(null);
  const drag = useRef<0 | 1 | null>(null);
  const hm = Math.max(1, ...vals);
  let sel = 0, all = 0;
  vals.forEach((vv, k) => { all += vv; if (k >= ia && k <= ib) sel += vv; });
  const idxAt = (cx: number, end: boolean) => {
    const r = track.current!.getBoundingClientRect();
    const u = ((cx - r.left) / r.width) * N;
    return Math.max(0, Math.min(N - 1, end ? Math.ceil(u) - 1 : Math.floor(u)));
  };
  const cur = useRef({ ia, ib }); cur.current = { ia, ib };
  const chRef = useRef(onChange); chRef.current = onChange;
  useEffect(() => {
    const mv = (e: PointerEvent) => {
      if (drag.current == null) return;
      const { ia: A, ib: B } = cur.current;
      if (drag.current === 0) { const k = Math.min(idxAt(e.clientX, false), B); if (k !== A) chRef.current(hs[k], hs[B]); }
      else { const k = Math.max(idxAt(e.clientX, true), A); if (k !== B) chRef.current(hs[A], hs[k]); }
    };
    const up = () => { drag.current = null; };
    document.addEventListener('pointermove', mv); document.addEventListener('pointerup', up); document.addEventListener('pointercancel', up);
    return () => { document.removeEventListener('pointermove', mv); document.removeEventListener('pointerup', up); document.removeEventListener('pointercancel', up); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const key = (w: 0 | 1) => (e: React.KeyboardEvent) => {
    const d = e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -1 : e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 1 : 0;
    if (!d) return; e.preventDefault();
    if (w === 0) { const k = Math.max(0, Math.min(ib, ia + d)); onChange(hs[k], hs[ib]); }
    else { const k = Math.min(N - 1, Math.max(ia, ib + d)); onChange(hs[ia], hs[k]); }
  };
  // 棒をタップ：近いほうのつまみをそこへ
  const tapBar = (k: number) => { if (Math.abs(k - ia) <= Math.abs(k - ib)) onChange(hs[Math.min(k, ib)], hs[ib]); else onChange(hs[ia], hs[Math.max(k, ia)]); };
  return (
    <div className="hsl">
      <p className="hrd">{hourLabel(x, y)}<small>{all ? Math.round((sel / all) * 100) : 0}% の売上</small></p>
      <div className="hhist">{vals.map((vv, k) => <span key={k} className={k >= ia && k <= ib ? 'on' : ''} style={{ height: `${Math.max(3, Math.round((vv / hm) * 100))}%` }} onClick={() => tapBar(k)} />)}</div>
      <div className="htr" ref={track}>
        <div className="hfill" style={{ left: `${(ia / N) * 100}%`, width: `${((ib - ia + 1) / N) * 100}%` }} />
        {([0, 1] as const).map((w) => (
          <button key={w} className="hth" role="slider" aria-label={w ? '終わりの時間' : 'はじめの時間'} aria-valuemin={hs[0]} aria-valuemax={hs[N - 1]}
            aria-valuenow={w ? y : x} aria-valuetext={`${w ? y : x}時`} style={{ left: `${((w ? ib + 1 : ia) / N) * 100}%` }}
            onPointerDown={(e) => { e.preventDefault(); drag.current = w; }} onKeyDown={key(w)} />
        ))}
      </div>
      <div className="htk">{hs.map((h, k) => <span key={h} className={k >= ia && k <= ib ? 'on' : ''}>{k % 2 ? '' : h}</span>)}</div>
      <p className="hint">つまみをドラッグ、または棒をタップで近いほうの端をそこへ</p>
    </div>
  );
}
