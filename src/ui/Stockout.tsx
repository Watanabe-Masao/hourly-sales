// 売り切れの疑い ＋ 選んだ商品の「最後に売れた時刻」の日別推移（連動しているのでセットで見せる）
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useSql } from '../data/useSql';
import { useApp, useCond, LV } from '../state/store';
import { periodDates, hn } from '../lib/period';
import { periodItemHoursSql, soSummary, closeSql, hourIndex, itemHoursSql, itemDaysSql, itemTrendSql, refDates, soCalc, storeDaySql, trendDates, type SoRow } from '../lib/stockout';
import { nodeName, type Node, type Scope } from '../lib/scope';
import { Shell } from './Shell';
import { tapRow } from './a11y';
import { useHintOnce } from './hint';
import { SqlNote } from './SqlNote';
import { money } from '../lib/fmt';
import { LastSale } from './LastSale';

export type SoState = { st: number | null; d: number | null; it: number | null; tab?: 'list' | 'sum' | 'close' };

export function Stockout({ init, onChange, onClose, onOpenCell }: {
  init: SoState; onChange: (s: SoState) => void; onClose: () => void; onOpenCell: (sc: Scope) => void;
}) {
  const ds = useApp((s) => s.ds)!;
  const v = useApp((s) => s.v);
  const cond = useCond();
  const pd = useMemo(() => periodDates(ds, v.period, v.from, v.to), [ds, v.period, v.from, v.to]);
  const scope: Node | null = v.path.length ? [v.path.length - 1, v.path[v.path.length - 1]] : null;
  const [s, setS] = useState<SoState>(init);
  // 状態の更新と親への知らせは分けて行う（setState の中で他の状態を変えない）
  const upd = (p: Partial<SoState>) => { const n = { ...s, ...p }; setS(n); onChange(n); };
  const titleId = useId();
  useHintOnce('so');

  // 店と日が決まっていなければ、期間でいちばん売れた店・日にする
  const sd = useSql(s.st == null || s.d == null ? [storeDaySql(pd)] : null, ([r]) => r as { store: number; d: number; a: number }[]);
  useEffect(() => {
    if (!sd.data) return;
    const tS = new Map<number, number>();
    sd.data.forEach((r) => tS.set(Number(r.store), (tS.get(Number(r.store)) || 0) + Number(r.a)));
    const st = s.st ?? (v.store >= 0 ? v.store : [...tS.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0);
    const best = sd.data.filter((r) => Number(r.store) === st).sort((a, b) => Number(b.a) - Number(a.a))[0];
    upd({ st, d: s.d != null && pd.includes(s.d) ? s.d : best ? Number(best.d) : pd[pd.length - 1] });
  }, [sd.data]); // eslint-disable-line react-hooks/exhaustive-deps

  const st = s.st, d = s.d;
  const hi = useMemo(() => hourIndex(ds), [ds]);
  const NH = ds.hours.length;
  const ref = useMemo(() => (d == null ? [] : refDates(pd, d, ds.dates.length)), [pd, d, ds]);
  const tds = useMemo(() => (d == null ? [] : trendDates(pd, d, ds.dates.length)), [pd, d, ds]);
  const list = useSql(st != null && d != null ? [closeSql(st, [d]), itemHoursSql(ds, st, [d], scope, cond), itemHoursSql(ds, st, ref, scope, cond), itemDaysSql(ds, st, ref, scope, cond)] : null, ([c, day, prof, nd]) => {
    const C = c[0] ? hi.get(Number(c[0].c)) ?? null : null;
    const dm = new Map<number, [number, number][]>();
    for (const r of day) { const k = Number(r.k), x = hi.get(Number(r.x)); if (x == null) continue; let a = dm.get(k); if (!a) dm.set(k, (a = Array.from({ length: NH }, () => [0, 0] as [number, number]))); a[x][0] += Number(r.q); a[x][1] += Number(r.a); }
    const pm = new Map<number, number[]>();
    for (const r of prof) { const k = Number(r.k), x = hi.get(Number(r.x)); if (x == null) continue; let a = pm.get(k); if (!a) pm.set(k, (a = Array(NH).fill(0))); a[x] += Number(r.q); }
    const refN = new Map(nd.map((r) => [Number(r.k), Number(r.n)]));
    return { C, res: C == null ? [] : soCalc(dm, pm, C, ds.hours, 20, refN) };
  });
  const res = list.data?.res ?? [];
  const C = list.data?.C ?? null;
  // 選んだ商品は、日や店を変えても残す（一覧にいなくても日別推移は出す）
  const it = s.it ?? res[0]?.i ?? null;
  const itOut = it != null && list.data && !res.some((r) => r.i === it);

  const trend = useItemTrend(st, it, tds);

  const dayRef = useRef<HTMLDivElement>(null);
  useEffect(() => { dayRef.current?.querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'nearest', inline: 'center' }); }, [d]);

  const scn = scope ? nodeName(ds, scope) : '全部門';
  const sub = st != null && d != null ? `${scn}・${ds.stores[st]}店・${ds.dates[d].label}${C != null ? `（店全体の最終販売 ${hn(ds.hours[C])}）` : ''}` : '';
  return (
    <Shell titleId={titleId} title={<b id={titleId}>{s.tab === 'close' ? '最終販売を調べる' : s.tab === 'sum' ? '売り切れの疑い（期間まとめ）' : '売り切れの疑い'}</b>} sub={s.tab === 'close' ? (st != null && d != null ? `${ds.stores[st]}店・${ds.dates[d].label}` : '')  : s.tab === 'sum' && st != null ? `${scn}・${ds.stores[st]}店・期間の${pd.length}日` : sub} onClose={onClose} busy={list.loading || trend.loading}>
      <div className="caltab">
        <button aria-pressed={!s.tab || s.tab === 'list'} onClick={() => upd({ tab: 'list' })}>日ごと<small>その日に止まった売れ筋</small></button>
        <button aria-pressed={s.tab === 'sum'} onClick={() => upd({ tab: 'sum' })}>期間まとめ<small>何日あったか</small></button>
        <button aria-pressed={s.tab === 'close'} onClick={() => upd({ tab: 'close' })}>最終販売<small>商品と店全体</small></button>
      </div>
      {s.tab === 'close' ? <>
        {v.store < 0 && <div className="seg">{ds.stores.map((x, i) => <button key={i} aria-pressed={i === st} onClick={() => upd({ st: i })}>{x}店</button>)}</div>}
        <div className="sodays">{pd.map((x) => <button key={x} aria-pressed={x === d} onClick={() => upd({ d: x })}>{ds.dates[x].label}</button>)}</div>
        {st != null && d != null && <LastSale st={st} d={d} it={s.it ?? res[0]?.i ?? null} onItem={(i) => upd({ it: i })} onStockout={() => upd({ tab: 'list' })} />}
        <h4 className="soh4">店全体の最終販売（店×日）</h4>
        <CloseTable pd={pd} st={st} d={d} onPick={(st2, d2) => upd({ st: st2, d: d2 })} />
      </>
      : s.tab === 'sum' ? <>
        {v.store < 0 && <div className="seg">{ds.stores.map((x, i) => <button key={i} aria-pressed={i === st} onClick={() => upd({ st: i })}>{x}店</button>)}</div>}
        {st != null && <SoSumView pd={pd} st={st} scope={scope} onPick={(i, dd) => upd({ it: i, d: dd, tab: 'list' })} />}
      </> : <>
      {v.store < 0 && (
        <div className="seg">{ds.stores.map((x, i) => <button key={i} aria-pressed={i === st} onClick={() => upd({ st: i })}>{x}店</button>)}</div>
      )}
      <div className="sodays" ref={dayRef}>{pd.map((x) => <button key={x} aria-pressed={x === d} onClick={() => upd({ d: x })}>{ds.dates[x].label}</button>)}</div>
      <div className="soleg"><span><i style={{ background: 'var(--co)' }} />時間ごとの販売数</span><span><i style={{ background: '#ef5d6b' }} />売れていない時間（店全体の最終販売まで）</span><span><i style={{ background: 'var(--ink)', opacity: 0.2 }} />店全体の最終販売より後</span></div>
      <p className="sohelp">その日の店全体の最終販売（店ごとに、全商品のうち最後に売れた時台。営業時間ではありません）より2時間以上早く売れなくなった売れ筋{scope ? `（${LV[scope[0]]}「${scn}」の中）` : ''}。「あと約○点」は、ふだんの時間の売れ方（参照日）から見て、その時台までに売れたはずの数。行をタップで下に日別の推移。</p>
      {list.error && <p className="err">集計できませんでした：{list.error}</p>}
      {list.data && (C == null ? <p className="son">この日は、この店の販売記録がありません（データが無いので判断できません）</p>
        : !res.length ? <p className="son">店全体の最終販売より早く売れなくなった売れ筋はありませんでした</p>
          : <SoList ds={ds} res={res} C={C} it={it} onPick={(i) => upd({ it: i })} />)}
      {trend.error && <p className="err">日別推移を集計できませんでした：{trend.error}</p>}
      {it != null && itOut && <p className="sohelp">「{ds.levels[3][it][0]}」はこの日の一覧には入っていません（日別推移だけ表示）。</p>}
      {it != null && trend.data && st != null && (
        <>
          <SoTrend key={it + ':' + st} ds={ds} name={ds.levels[3][it][0]} store={ds.stores[st]} pts={trend.data} />
          <div className="sobtn">
            <button onClick={() => onOpenCell({ node: [3, it], store: st, dates: d != null ? [d] : pd, hours: ds.hours.slice() })}>この商品のグラフと内訳</button>
          </div>
        </>
      )}
      <p className="sonote">売り切れの「疑い」です。棚替え・予約品・終売でも同じ形になります。</p>
      </>}
    </Shell>
  );
}

/** 長い名前は … で切る */
const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + '…' : s);


function SoList({ ds, res, C, it, onPick }: { ds: { hours: number[]; levels: [string, number, string][][] }; res: SoRow[]; C: number; it: number | null; onPick: (i: number) => void }) {
  const NH = ds.hours.length, W = 340, L0 = 118, R = 6, rowH = 44, T = 14;
  const x = (k: number) => L0 + ((W - L0 - R) * k) / Math.max(1, NH - 1), cw = (W - L0 - R) / Math.max(1, NH - 1) - 2, Ht = T + rowH * res.length + 16;
  return (
    <>
    <svg className="sosv soaxt" viewBox={`0 0 ${W} 16`} aria-hidden="true">
      {ds.hours.map((h, k) => (k % 2 ? null : <text key={h} x={x(k)} y={12} textAnchor="middle" className="soax">{h}</text>))}
      <text x={L0 - 6} y={12} textAnchor="end" className="soax">時台 →</text>
    </svg>
    <svg className="sosv" viewBox={`0 0 ${W} ${Ht}`} aria-label="売り切れの疑いの商品">
      {ds.hours.map((h, k) => (k % 2 ? null : <g key={h}><line x1={x(k)} x2={x(k)} y1={T - 6} y2={Ht - 16} stroke="var(--line)" opacity={0.6} /><text x={x(k)} y={Ht - 3} textAnchor="middle" className="soax">{h}</text></g>))}
      <rect x={x(C) + cw / 2 + 1} y={T - 6} width={Math.max(0, W - R - x(C) - cw / 2 - 1)} height={Ht - 16 - T + 6} fill="var(--ink)" fillOpacity={0.1} />
      <text x={(x(C) + W) / 2} y={T + 4} textAnchor="middle" className="soax">店の最終販売より後</text>
      {res.map((r, j) => {
        const yy = T + rowH * j + rowH / 2, mx = Math.max(...r.hq) || 1;
        return (
          <g key={r.i} className={'sor' + (it === r.i ? ' on' : '')} {...tapRow(() => onPick(r.i))} aria-label={`${ds.levels[3][r.i][0]} ${r.q}点、あと約${Math.round(r.ex)}点${r.ref != null ? `、推定に使えた参照日 ${r.ref}日` : ''}`}>
            <rect x={0} y={yy - rowH / 2} width={W} height={rowH} rx={6} className="sobg" />
            <text x={L0 - 6} y={yy - 1} textAnchor="end" className="sonm">{clip(ds.levels[3][r.i][0], 10)}</text>
            <text x={L0 - 6} y={yy + 11} textAnchor="end" className="soax">{r.q}点・あと約{Math.round(r.ex)}点{r.ref != null ? `（参照${r.ref}日）` : ''}</text>
            {r.hq.map((v, k) => (v > 0 ? <rect key={k} x={x(k) - cw / 2} y={yy + 2 - (12 * v) / mx} width={cw} height={Math.max(1.5, (12 * v) / mx)} rx={1} fill="var(--co)" /> : null))}
            <rect x={x(r.L) + cw / 2 + 1} y={yy + 1} width={Math.max(0, x(C) - x(r.L))} height={3} rx={1.5} fill="#ef5d6b" />
          </g>
        );
      })}
    </svg>
    </>
  );
}

export type TP = { d: number; l: number | null; c: number | null; q: number; gap: number | null };
export function SoTrend({ ds, name, store, pts }: { ds: { hours: number[]; dates: { label: string }[] }; name: string; store: string; pts: TP[] }) {
  const [pi, setPi] = useState<number | null>(null);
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

/**
 * 店全体の最終販売の一覧（縦：日、横：店）。その日に店の全商品で最後に売れた時台（営業時間ではない）。
 * その店のいつも（期間でいちばん多い時台）より早い日に「早」と印。売上の無い日は「記録なし」。タップでその店・日の売り切れの疑いへ
 */
function CloseTable({ pd, st, d, onPick }: { pd: number[]; st: number | null; d: number | null; onPick: (st: number, d: number) => void }) {
  const ds = useApp((s) => s.ds)!;
  const q = useSql(ds.stores.map((_, i) => closeSql(i, pd)), (rs) => rs.map((r) => new Map(r.map((z) => [Number(z.d), Number(z.c)]))));
  const usual = (q.data ?? []).map((m) => {
    const cnt = new Map<number, number>();
    m.forEach((c) => cnt.set(c, (cnt.get(c) || 0) + 1));
    return [...cnt.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0]?.[0] ?? null;
  });
  return (
    <>
      <p className="sohelp">その日に店の全商品で最後に売れた時台です。営業時間を取り込んでいるわけではないので、閉店時刻とは限りません。いつもより早い日に「早」、売上の記録が無い日は「記録なし」。マスをタップで、上の店・日をその日に。</p>
      <SqlNote q={q} />
      {q.data && (
        <div className="mx clt">
          <table>
            <thead>
              <tr><th>日付</th>{ds.stores.map((x) => <th key={x}>{x}店</th>)}</tr>
            </thead>
            <tbody>
              <tr className="mt"><th>いつも</th>{usual.map((u, i) => <td key={i}>{u != null ? hn(u) : '—'}</td>)}</tr>
              {pd.map((dd) => (
                <tr key={dd}>
                  <th>{ds.dates[dd].label}</th>
                  {ds.stores.map((_, i) => {
                    const c = q.data![i].get(dd), early = c != null && usual[i] != null && c < usual[i]!;
                    if (c == null) return <td key={i} className="off">記録なし</td>;
                    return (
                      <td key={i} className={(early ? 'early' : '') + (st === i && d === dd ? ' on' : '')} {...tapRow(() => onPick(i, dd))}
                        aria-label={`${ds.stores[i]}店 ${ds.dates[dd].label} 店全体の最終販売 ${hn(c)}${early ? '（いつもより早い）' : ''}`}>
                        {hn(c)}{early && <em>早</em>}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

/** 期間まとめ：期間の中で疑いのあった日数（多い順）。たびたび早く止まる商品＝発注量そのものを見直す候補 */
function SoSumView({ pd, st, scope, onPick }: { pd: number[]; st: number; scope: Node | null; onPick: (it: number, d: number) => void }) {
  const ds = useApp((s) => s.ds)!;
  const v = useApp((s) => s.v);
  const cond = useCond();
  const hi = useMemo(() => hourIndex(ds), [ds]);
  const ok = pd.length >= 5;
  const q = useSql(ok ? [closeSql(st, pd), periodItemHoursSql(ds, st, pd, scope, cond)] : null, ([c, r]) => {
    const close = new Map<number, number>();
    c.forEach((z) => { const k = hi.get(Number(z.c)); if (k != null) close.set(Number(z.d), k); });
    const days = new Map<number, Map<number, [number, number][]>>();
    for (const z of r) {
      const d = Number(z.d), k = Number(z.k), x = hi.get(Number(z.x)); if (x == null) continue;
      let m = days.get(d); if (!m) days.set(d, (m = new Map()));
      let a = m.get(k); if (!a) m.set(k, (a = Array.from({ length: ds.hours.length }, () => [0, 0] as [number, number])));
      a[x][0] += Number(z.q); a[x][1] += Number(z.a);
    }
    return soSummary(days, close, ds.hours);
  });
  if (!ok) return <p className="son">期間を5日以上にすると、期間のまとめが出ます（ふだんの売れ方と比べるため）</p>;
  const top = (q.data ?? []).slice(0, 30), mx = Math.max(1, ...top.map((x) => x.days.length));
  return (
    <>
      <p className="sohelp">{ds.stores[st]}店で、期間（{pd.length}日）のうち、店全体の最終販売より2時間以上早く売れなくなった日の数{q.data ? `（疑いのあった${q.data.length}商品${q.data.length > top.length ? `のうち、多い順に${top.length}件` : ''}）` : ''}。「参照」は推定に使えた、ほかの日の数。<b>日数が多い商品は、発注量そのものを見直す候補</b>。行をタップで、いちばん新しいその日の詳しい形へ。</p>
      <SqlNote q={q} what="期間のまとめの集計" />
      {q.data && !top.length && <p className="son">期間の中で、店全体の最終販売より早く売れなくなった売れ筋はありませんでした</p>}
      {top.length > 0 && (
        <table className="sost2">
          <thead><tr><th>商品</th><th>疑いの日</th><th>あと約（合計）</th><th>参照</th></tr></thead>
          <tbody>{top.map((r) => (
            <tr key={r.i} {...tapRow(() => onPick(r.i, r.days[r.days.length - 1]))} aria-label={`${ds.levels[3][r.i][0]}：${r.days.length}日`}>
              <th>{ds.levels[3][r.i][0]}</th>
              <td><span className="sobar"><i style={{ width: `${(r.days.length / mx) * 100}%` }} /></span>{r.days.length}日</td>
              <td>{Math.round(r.ex).toLocaleString()}点<small>{money(r.yen, v.unit)}</small></td>
              <td>{r.ref}日</td>
            </tr>))}
          </tbody>
        </table>
      )}
    </>
  );
}
