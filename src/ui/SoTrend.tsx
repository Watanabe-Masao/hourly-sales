// 1商品の「最終販売の時台」の日別推移（店全体の最終販売と重ねて）。売り切れの疑い・最終販売の画面で使う
import { useMemo, useRef, useState } from 'react';
import { useSql } from '../data/useSql';
import { useApp } from '../state/store';
import { hn } from '../lib/period';
import { closeSql, hourIndex, itemTrendSql } from '../lib/stockout';

export type TP = { d: number; l: number | null; c: number | null; q: number; gap: number | null };
/** sel / onPick を渡すと、選んだ日を外から持つ（最終販売の画面で、下のその日の根拠と連動させる） */
export function SoTrend({ ds, name, store, pts, sel, onPick }: { ds: { hours: number[]; dates: { label: string }[] }; name: string; store: string; pts: TP[]; sel?: number | null; onPick?: (d: number) => void }) {
  const [pi0, setPi0] = useState<number | null>(null);
  const ctl = onPick != null;
  const pi = ctl ? (() => { const i = pts.findIndex((p) => p.d === sel); return i < 0 ? null : i; })() : pi0;
  const setPi = (i: number | null) => { if (ctl) { if (i != null) onPick!(pts[i].d); } else setPi0(i); };
  const pick = pi != null ? pts[pi] : null;
  const svgRef = useRef<SVGSVGElement>(null);
  // 日の選び方：グラフのどこをタップしても、いちばん近い日を選ぶ（日が多くても選べる）。‹ › で1日ずつ
  const pickAt = (clientX: number) => {
    const r = svgRef.current?.getBoundingClientRect(); if (!r) return;
    const vx = ((clientX - r.left) / r.width) * W;
    setPi(Math.max(0, Math.min(pts.length - 1, Math.round((vx - L) / bw - 0.5))));
  };
  const NH = ds.hours.length, W = 340, L = 34, R = 6, T = 8, B = 38, Ht = 196, bw = (W - L - R) / Math.max(1, pts.length);
  const x = (i: number) => L + bw * (i + 0.5), y = (k: number) => T + (Ht - T - B) * (1 - k / Math.max(1, NH - 1));
  const mq = Math.max(1, ...pts.map((p) => p.q));
  const segs = (a: (string | null)[]) => { const o: string[][] = []; let c: string[] = []; a.forEach((p) => { if (p == null) { if (c.length) o.push(c); c = []; } else c.push(p); }); if (c.length) o.push(c); return o; };
  const step = Math.ceil(pts.length / 7);
  const n = pts.filter((p) => (p.gap ?? 0) >= 2).length, act = pts.filter((p) => p.l != null).length;
  return (
    <div className="sotrw">
      <p className="sost">「{name}」最終販売の時台の日別推移<small>{store}店</small></p>
      <svg className="sosv" ref={svgRef} viewBox={`0 0 ${W} ${Ht}`} role="img" aria-label={`${name}の最終販売の時台の日別推移`} onClick={(e) => pickAt(e.clientX)} style={{ cursor: 'pointer' }}>
        {pick && <rect x={x(pi!) - bw / 2} y={T} width={Math.max(2, bw)} height={Ht - T - B + 22} fill="var(--co)" fillOpacity={0.15} />}
        {ds.hours.map((h, k) => (k % 4 ? null : <g key={h}><line x1={L} x2={W - R} y1={y(k)} y2={y(k)} stroke="var(--line)" opacity={0.6} /><text x={L - 4} y={y(k) + 3} textAnchor="end" className="soax">{h}時</text></g>))}
        {segs(pts.map((p, i) => (p.c == null ? null : `${x(i)},${y(p.c)}`))).map((s, j) => <polyline key={'c' + j} fill="none" stroke="var(--mut)" strokeWidth={1.5} strokeDasharray="4 3" points={s.join(' ')} />)}
        {pts.map((p, i) => { const h = (20 * p.q) / mq; return p.q ? <rect key={'q' + i} x={x(i) - bw / 2 + 1.5} y={Ht - B + 22 - h} width={Math.max(1, bw - 3)} height={Math.max(1.5, h)} rx={1.5} fill="var(--co)" fillOpacity={0.5} /> : null; })}
        {segs(pts.map((p, i) => (p.l == null ? null : `${x(i)},${y(p.l)}`))).map((s, j) => <polyline key={'l' + j} fill="none" stroke="var(--co)" strokeWidth={2} points={s.join(' ')} />)}
        {pts.map((p, i) => (p.l == null
          ? (p.c != null && pts.length <= 31 ? <text key={'x' + i} x={x(i)} y={y(0) + 3} textAnchor="middle" className="soax">×</text> : null)
          : <circle key={'p' + i} cx={x(i)} cy={y(p.l)} r={(p.gap ?? 0) >= 2 ? 4.5 : 3} fill={(p.gap ?? 0) >= 2 ? '#ef5d6b' : 'var(--co)'} stroke={pi === i ? '#fff' : 'var(--zone)'} strokeWidth={pi === i ? 2 : 1.5} />))}
        {pts.map((p, i) => (i % step === 0 ? <text key={'t' + i} x={x(i)} y={Ht - 2} textAnchor="middle" className="soax">{ds.dates[p.d].label.replace(/\(.*$/, '')}</text> : null))}
      </svg>
      <div className="sonav">
        <button className="ib" aria-label="前の日" disabled={pi === 0} onClick={() => setPi(pi == null ? pts.length - 1 : Math.max(0, pi - 1))}>‹</button>
      <p className="soinfo" aria-live="polite">{pick
        ? <><b>{ds.dates[pick.d].label}</b>　商品：{pick.l != null ? `最終販売 ${hn(ds.hours[pick.l])}` : pick.c != null ? '販売記録なし' : 'データが無く不明'}　／　店全体：{pick.c != null ? `最終販売 ${hn(ds.hours[pick.c])}` : 'データが無く不明'}{(pick.gap ?? 0) >= 2 && <em>　店全体より{pick.gap}時間早い</em>}</>
        : 'グラフをタップ（または ‹ ›）でその日の詳細'}</p>
        <button className="ib" aria-label="次の日" disabled={pi === pts.length - 1} onClick={() => setPi(pi == null ? 0 : Math.min(pts.length - 1, pi + 1))}>›</button>
      </div>
      <div className="soleg"><span><i style={{ background: 'var(--co)' }} />商品の最終販売</span>{pts.length <= 31 && <span>×＝店の販売はあったが、この商品の販売記録なし</span>}<span><i style={{ background: '#ef5d6b' }} />店全体より2時間以上早く止まった日</span><span><i className="dash" />店全体の最終販売（全商品で最後に売れた時台）</span><span><i style={{ background: 'var(--co)', opacity: 0.5 }} />販売数</span></div>
      <p className="soread">売れた{act}日のうち、店全体の最終販売より2時間以上早く止まった日は<b>{n}日</b>。{n >= 3 ? 'たびたび早く止まっている → 発注量そのものが少ない可能性。' : n ? '特定の日だけ → その日の需要の読み違い。' : 'ふだんは店全体の最終販売の近くまで売れている。'}</p>
    </div>
  );
}

/** 1商品の最終販売の時台と、店全体の最終販売の日別（日別推移の元） */
export function useItemTrend(st: number | null, it: number | null, tds: number[]) {
  const ds = useApp((s) => s.ds)!;
  const hi = useMemo(() => hourIndex(ds), [ds]);
  return useSql(st != null && it != null && tds.length ? [closeSql(st, tds), itemTrendSql(st, it, tds)] : null, ([c, t]) => {
    const close = new Map(c.map((r) => [Number(r.d), hi.get(Number(r.c)) ?? null]));
    const last = new Map<number, number>(), qty = new Map<number, number>();
    for (const r of t) { const dd = Number(r.d), x = hi.get(Number(r.x)), q = Number(r.q); if (x == null || q <= 0) continue; qty.set(dd, (qty.get(dd) || 0) + q); if (x > (last.get(dd) ?? -1)) last.set(dd, x); }
    return tds.map((dd): TP => { const l = last.get(dd) ?? null, cc = close.get(dd) ?? null; return { d: dd, l, c: cc, q: qty.get(dd) || 0, gap: l != null && cc != null ? ds.hours[cc] - ds.hours[l] : null }; });
  });
}

