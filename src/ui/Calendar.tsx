// 期間と時間帯を選ぶ：カレンダー（日ごとの売上の棒・休みの日）と、時間帯のスライダー（時間ごとの売上の棒）。
// 下で「決定」を押すまで表は変えない。決定したら「元に戻す」つきで知らせる。
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useTarget } from './target';
import { useSql } from '../data/useSql';
import { useApp } from '../state/store';
import { effectiveEx } from '../lib/agg';
import { presets, periodDates, hourLabel } from '../lib/period';
import { exWhere, nodeWhere, openDaysSql, type Node } from '../lib/scope';
import { fmtInt } from '../lib/fmt';
import { Shell } from './Shell';
import { changeView, toast } from './toast';
import { useVariant } from './variant';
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
  // B（試し中）：選んだらすぐ表に反映する（× はただ閉じる）。開いたときの指定を覚えておき、閉じるときに「元に戻す」を出す
  const isB = useVariant((s) => s.ab) === 'b';
  const v0 = useRef(v);
  const pd0 = periodDates(ds, v.period, v.from, v.to);
  const hs = ds.hours;
  // 下書き（決定まで表は変えない）
  const [tab] = useState<CalTab>(tab0);
  const [p, setP] = useState(presets(ds).some((x) => x.key === v.period) ? v.period : 'custom');
  const [f, setF] = useState(pd0[0] ?? 0);
  const [t, setT] = useState(pd0[pd0.length - 1] ?? 0);
  const [pend, setPend] = useState(false);
  const [h1, setH1] = useState(v.h1 ?? hs[0]);
  const [h2, setH2] = useState(v.h2 ?? hs[hs.length - 1]);
  const a = Math.min(f, t), b = Math.max(f, t);
  const x = Math.min(h1, h2), y = Math.max(h1, h2);
  const allDay = x === hs[0] && y === hs[hs.length - 1];

  // 月ごとのまとまり
  const months = useMemo(() => {
    const g: { key: string; m: number; lead: number; days: Map<number, number>; max: number }[] = [];
    ds.dates.forEach((d, i) => {
      const key = d.ymd.slice(0, 7);
      let m = g.find((x) => x.key === key);
      if (!m) {
        const first = new Date(+key.slice(0, 4), +key.slice(5, 7) - 1, 1);
        const last = new Date(+key.slice(0, 4), +key.slice(5, 7), 0).getDate();
        g.push((m = { key, m: +key.slice(5, 7), lead: first.getDay(), days: new Map(), max: last }));
      }
      m.days.set(+d.ymd.slice(8, 10), i);
    });
    return g;
  }, [ds]);
  const [mi, setMi] = useState(() => Math.max(0, months.findIndex((g) => [...g.days.values()].includes(a))));

  // 日ごと・時間ごとの売上（今の店・階層・除外で）
  const node: Node | null = v.path.length ? [v.path.length - 1, v.path[v.path.length - 1]] : null;
  const base = [...(v.store >= 0 ? [`store = ${v.store | 0}`] : []), ...(node ? nodeWhere(node) : []), ...selWhere(v.sel), ...exWhere(ds, effectiveEx(ds, v))];
  const dq = useSql([`SELECT d, sum(a)::DOUBLE AS a FROM facts ${base.length ? 'WHERE ' + base.join(' AND ') : ''} GROUP BY 1`, ...(v.store >= 0 ? [openDaysSql(v.store, ds.dates.map((_, i) => i))] : [])],
    ([r, o]) => ({ day: new Map(r.map((z) => [Number(z.d), Number(z.a)])), open: o ? new Set(o.map((z) => Number(z.d))) : null }));
  const hq = useSql([`SELECT h, sum(a)::DOUBLE AS a FROM facts WHERE ${['d BETWEEN ' + (a | 0) + ' AND ' + (b | 0), ...base].join(' AND ')} GROUP BY 1`],
    ([r]) => new Map(r.map((z) => [Number(z.h), Number(z.a)])));
  const dmax = Math.max(1, ...(dq.data ? [...dq.data.day.values()] : [1]));

  const pickPreset = (k: string) => { const d = periodDates(ds, k); setP(k); setF(d[0]); setT(d[d.length - 1]); setPend(false); const m = months.findIndex((g) => [...g.days.values()].includes(d[0])); if (m >= 0) setMi(m); if (isB) set({ period: k }); };
  /** B：日を選んだ（lo＝hi なら1日） */
  const pickDays = (lo: number, hi: number) => { setP('custom'); setF(lo); setT(hi); setPend(false); set(lo === hi ? { period: `d:${lo}` } : { period: 'custom', from: lo, to: hi }); };
  const tapDay = (i: number) => {
    if (!pend) { setF(i); setT(i); setPend(true); setP('custom'); return; }
    setT(i); setPend(false); setP('custom');
  };
  const pickH = (k: string) => {
    const r: Record<string, [number, number]> = { all: [hs[0], hs[hs.length - 1]], am: [hs[0], 11], pm: [12, 16], ev: [17, hs[hs.length - 1]] };
    setH1(r[k][0]); setH2(r[k][1]);
  };
  const hpre = HPRE.find(([k]) => { const r: Record<string, [number, number]> = { all: [hs[0], hs[hs.length - 1]], am: [hs[0], 11], pm: [12, 16], ev: [17, hs[hs.length - 1]] }; return r[k][0] === x && r[k][1] === y; })?.[0] ?? '';

  const dTxt = p !== 'custom' ? presets(ds).find((z) => z.key === p)?.label ?? '' : a === b ? ds.dates[a].label : `${ds.dates[a].label}〜${ds.dates[b].label}`;
  const hTxt = allDay ? '終日' : hourLabel(x, y);
  const decide = () => {
    const per = p !== 'custom' ? { period: p } : a === b ? { period: `d:${a}` } : { period: 'custom', from: a, to: b };
    const nh1 = allDay ? null : x, nh2 = allDay ? null : y;
    const samePer = per.period === v.period && (per.period !== 'custom' || (per.from === v.from && per.to === v.to));
    onClose();
    if (samePer && nh1 === v.h1 && nh2 === v.h2) return; // 変えていなければ何もしない
    changeView(`${dTxt}・${hTxt}にしました`, () => set({ ...per, h1: nh1, h2: nh2 }), tg);
  };

  // B：時間帯は、つまみを止めてから少し待って反映する（動かしている間じゅう集計し直さない）
  const nh1 = allDay ? null : x, nh2 = allDay ? null : y;
  useEffect(() => {
    if (!isB || tab !== 'h' || (nh1 === v.h1 && nh2 === v.h2)) return;
    const tm = setTimeout(() => set({ h1: nh1, h2: nh2 }), 350);
    return () => clearTimeout(tm);
  }, [isB, tab, nh1, nh2]); // eslint-disable-line react-hooks/exhaustive-deps
  const closeB = () => {
    const o = v0.current;
    if (tab === 'h' && (nh1 !== v.h1 || nh2 !== v.h2)) set({ h1: nh1, h2: nh2 }); // 待っている途中で閉じても反映する
    onClose();
    const per = tab === 'd' ? [v.period, v.period === 'custom' ? v.from : 0, v.period === 'custom' ? v.to : 0] : [o.period, 0, 0];
    const same = per[0] === o.period && (o.period !== 'custom' || (per[1] === o.from && per[2] === o.to)) && (tab === 'd' || (nh1 === o.h1 && nh2 === o.h2));
    if (!same) toast(`${tab === 'd' ? dTxt : hTxt}にしました`, () => { set({ period: o.period, from: o.from, to: o.to, h1: o.h1, h2: o.h2 }); toast('元に戻しました'); });
  };

  const g = months[mi];
  return (
    <Shell titleId={titleId} title={<b id={titleId}>{tab === 'd' ? '日付' : '時間帯'}</b>} sub={`${tab === 'd' ? `${dTxt}・${b - a + 1}日間` : hTxt}${isB ? '' : '。閉じると表に反映'}`} onClose={isB ? closeB : decide}>
      {/* 日付と時間帯は指定の②・③で別々に開くので、ここで切り替えるボタンは置かない */}
      {tab === 'd' ? (
        <>
          <div className="opts">{presets(ds).map((z) => <button key={z.key} aria-pressed={p === z.key} onClick={() => pickPreset(z.key)}>{z.label}</button>)}</div>
          <SqlNote q={dq} what="日ごとの売上の集計" />
          {isB ? (
            <DaysB ds={ds} months={months} a={a} b={b} day={dq.data?.day ?? null} open={dq.data?.open ?? null} dmax={dmax} onPick={pickDays} />
          ) : g && (
            <div className="cal">
              <div className="calm">
                <button className="ib" aria-label="前の月" disabled={mi === 0} onClick={() => setMi(mi - 1)}>‹</button>
                <b>{g.key.slice(0, 4)}年{g.m}月</b>
                <button className="ib" aria-label="次の月" disabled={mi === months.length - 1} onClick={() => setMi(mi + 1)}>›</button>
              </div>
              <div className="calg">
                {WD.map((w, k) => <span key={w} className={'wd' + (k === 0 ? ' su' : k === 6 ? ' sa' : '')}>{w}</span>)}
                {Array.from({ length: g.lead }, (_, k) => <span key={'l' + k} />)}
                {Array.from({ length: g.max }, (_, k) => {
                  const d = k + 1, i = g.days.get(d), w = (g.lead + k) % 7;
                  if (i == null) return <button key={d} className="d" disabled><b>{d}</b></button>;
                  const off = !!dq.data?.open && !dq.data.open.has(i), inr = i >= a && i <= b;
                  const val = dq.data?.day.get(i) || 0;
                  const cls = ['d', w === 0 ? 'su' : w === 6 ? 'sa' : '', inr ? 'in' : '', i === a ? 'st' : '', i === b && !pend ? 'en' : ''].filter(Boolean).join(' ');
                  return (
                    <button key={d} className={cls} disabled={off} aria-pressed={inr} aria-label={`${ds.dates[i].label}${off ? ' 休み' : ` ${fmtInt(val / 1000)}千円`}`} onClick={() => tapDay(i)}>
                      <b>{d}</b>{off ? <small>休</small> : <i style={{ width: `${Math.round(6 + (18 * val) / dmax)}px` }} />}
                    </button>
                  );
                })}
              </div>
              <p className="hint">{pend ? 'おわりの日をタップしてください' : '日付をタップ → もう一度タップで範囲。棒の長さはその日の売上'}</p>
            </div>
          )}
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
 * B：月を縦に続けて並べる（月をまたぐ範囲も1回で選べる）。
 *  ・タップ＝その1日　・横になぞる＝範囲（なぞり始めたら、そのまま上下の週へも伸ばせる。縦に動かし始めたらスクロール）
 *  ・Shift を押しながら選ぶと、はじめの日からそこまでの範囲（キーボード・マウス用）
 */
function DaysB({ ds, months, a, b, day, open, dmax, onPick }: {
  ds: Dataset; months: Month[]; a: number; b: number; day: Map<number, number> | null; open: Set<number> | null; dmax: number; onPick: (lo: number, hi: number) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [pv, setPv] = useState<[number, number] | null>(null); // なぞっている途中の範囲
  const g = useRef<{ i0: number; x: number; y: number; on: boolean; id: number } | null>(null);
  const dragged = useRef(false);
  // 開いたとき、選んでいる日が見える位置へ
  useEffect(() => { box.current?.querySelector(`[data-i="${a}"]`)?.scrollIntoView({ block: 'center' }); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const at = (x: number, y: number) => {
    const el = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-i]');
    return el && box.current?.contains(el) ? Number(el.dataset.i) : null;
  };
  const down = (e: React.PointerEvent) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-i]');
    if (!el || (e.pointerType === 'mouse' && e.button !== 0)) return;
    g.current = { i0: Number(el.dataset.i), x: e.clientX, y: e.clientY, on: false, id: e.pointerId };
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
    const lo = Math.min(s.i0, i), hi = Math.max(s.i0, i);
    setPv((p) => (p && p[0] === lo && p[1] === hi ? p : [lo, hi]));
  };
  const end = (commit: boolean) => {
    const s = g.current;
    g.current = null;
    if (commit && s?.on && pv) onPick(pv[0], pv[1]);
    setPv(null);
    setTimeout(() => { dragged.current = false; }, 60); // なぞった直後のタップ扱いを捨てる
  };
  const lo = pv ? pv[0] : a, hi = pv ? pv[1] : b;
  return (
    <>
      <p className="hint calh">{pv ? `${ds.dates[lo].label}${lo === hi ? '' : `〜${ds.dates[hi].label}・${hi - lo + 1}日間`}` : 'タップで1日。横になぞると範囲（そのまま上下の週へも）'}</p>
      <div className="calb" ref={box} onPointerDown={down} onPointerMove={move} onPointerUp={() => end(true)} onPointerCancel={() => end(false)}>
        {months.map((mo) => (
          <section key={mo.key} className="cal">
            <h4 className="calt">{mo.key.slice(0, 4)}年{mo.m}月</h4>
            <div className="calg">
              {WD.map((w, k) => <span key={w} className={'wd' + (k === 0 ? ' su' : k === 6 ? ' sa' : '')}>{w}</span>)}
              {Array.from({ length: mo.lead }, (_, k) => <span key={'l' + k} />)}
              {Array.from({ length: mo.max }, (_, k) => {
                const d = k + 1, i = mo.days.get(d), w = (mo.lead + k) % 7;
                if (i == null) return <button key={d} className="d" disabled><b>{d}</b></button>;
                const off = !!open && !open.has(i), inr = i >= lo && i <= hi;
                const val = day?.get(i) || 0;
                const cls = ['d', w === 0 ? 'su' : w === 6 ? 'sa' : '', inr ? 'in' : '', i === lo ? 'st' : '', i === hi ? 'en' : ''].filter(Boolean).join(' ');
                return (
                  <button key={d} data-i={i} className={cls} aria-disabled={off || undefined} aria-pressed={inr} aria-label={`${ds.dates[i].label}${off ? ' 休み' : ` ${fmtInt(val / 1000)}千円`}`}
                    onClick={(e) => { if (dragged.current || off) return; if (e.shiftKey) onPick(Math.min(a, i), Math.max(a, i)); else onPick(i, i); }}>
                    <b>{d}</b>{off ? <small>休</small> : <i style={{ width: `${Math.round(6 + (18 * val) / dmax)}px` }} />}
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
