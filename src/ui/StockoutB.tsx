// 売り切れの疑い。問いは1つ「売り逃していそうな商品はどれか」。
//  ・範囲（店・日付）は上の帯で替える。ここに店や日のボタンは置かない。全店のときは、店ごとに調べて1つの一覧にまとめる
//  ・上の帯が1日なら「何時台で止まったか」、5日以上なら「何日で早く止まったか」。同じ一覧の形で出す
//  ・単品は、疑いのあるものだけを抜き出さない。カテゴリー（1つ下の階層）ごとに、その中の単品を売上の多い順に並べ、
//    疑いのあるものに「何時台で止まる・売り逃し 約○点」を付ける（同じ棚の中で、止まったものと最後まで売れたものを見比べる）
//  ・見方は2つ：「どこで」（カテゴリー・単品の一覧）と「いつ」（何時台に止まるものが多いか。日ごと・週ごとに並べる）
//  ・まとめ方を選べる：カテゴリー（部門・ライン・クラス）ごとの合計か、単品ごとか。カテゴリーの行を押すと、その中へ入る（売り逃し分析）
//  ・定義の文は「判定のしかた」に畳む。判定そのもの（lib/stockout.ts）は今までと同じ
import { selOfView } from '../lib/datesel';
import { useId, useMemo, useState } from 'react';
import { useSql } from '../data/useSql';
import { useApp, useCond, LV } from '../state/store';
import { hn, periodLabel, hourLabel } from '../lib/period';
import { closeSql, hourIndex, itemDaysSql, itemHoursSql, periodItemHoursSql, refDates, soCalc, soDaily, stopCounts, trendDates } from '../lib/stockout';
import { nodeName, type Node, type Scope } from '../lib/scope';
import { money } from '../lib/fmt';
import { Shell } from './Shell';
import { SqlNote } from './SqlNote';
import { changeView } from './toast';
import { LastSale } from './LastSale';
import { useItemTrend } from './SoTrend';
import { CloseTable, type SoState } from './Stockout';
import { chainOf } from './SalesTable';
import { Bars, marksOf } from './panel/GraphB';

/** 単品の行。q・a＝売上（数量・金額）。ex・yen＝売り逃しの数と金額（疑いが無ければ 0） */
type Base = { st: number; i: number; q: number; a: number; ex: number; yen: number; ref?: number };
/** 1日のとき：止まった時台（L）・店全体の最終販売（C）・時台ごとの販売数 */
type DayRow = Base & { kind: 'day'; L: number; C: number; hq: number[] };
/** 期間のとき：早く止まった日・売れた日 */
type SumRow = Base & { kind: 'sum'; days: number[]; sold: Set<number> };
type Row = DayRow | SumRow;
/** 日×商品（×店）の疑い：止まった時台（L）。「いつ」の分布の元 */
type Hit = { st: number; d: number; i: number; L: number; ex: number; yen: number };

const MAX = 120;

export function StockoutB({ init, onChange, onClose, onOpenCell }: {
  init: SoState; onChange: (s: SoState) => void; onClose: () => void; onOpenCell: (sc: Scope) => void;
}) {
  const ds = useApp((s) => s.ds)!;
  const v = useApp((s) => s.v);
  const set = useApp((s) => s.set);
  const cond = useCond();
  // 範囲は表の指定（見出しと同じ）。グラフから来るときは、グラフの範囲を表の指定にしてから開く（App の soFrom。UI69-04）
  const psel = useMemo(() => selOfView(ds, v), [ds, v.period, v.from, v.to]); // eslint-disable-line react-hooks/exhaustive-deps
  const pd = psel.dates;
  const vstore = v.store;
  const scope: Node | null = v.path.length ? [v.path.length - 1, v.path[v.path.length - 1]] : null;
  const [s, setS] = useState<SoState>(init);
  const upd = (p: Partial<SoState>) => { const n = { ...s, ...p }; setS(n); onChange(n); };
  const titleId = useId();
  const hi = useMemo(() => hourIndex(ds), [ds]);
  const NH = ds.hours.length;
  const sts = useMemo(() => (vstore >= 0 ? [vstore] : ds.stores.map((_, i) => i)), [vstore, ds]);
  const day = pd.length === 1 ? pd[0] : null;
  // ふだんの売れ方と比べるので、1日（前後の日を参照）か、5日以上（期間のほかの日を参照）のときに出す
  const ok = day != null || pd.length >= 5;
  const ref = useMemo(() => (day != null ? refDates(pd, day, ds.dates.length) : []), [pd, day, ds]);
  const sqls = !ok ? null : day != null
    ? sts.flatMap((st) => [closeSql(st, [day]), itemHoursSql(ds, st, [day], scope, cond), itemHoursSql(ds, st, ref, scope, cond), itemDaysSql(ds, st, ref, scope, cond)])
    : sts.flatMap((st) => [closeSql(st, pd), periodItemHoursSql(ds, st, pd, scope, cond)]);
  const q = useSql(sqls, (rs) => {
    const rows: Row[] = [];
    const hits: Hit[] = [];
    const close = new Map<number, number | null>(); // 1日のとき：店ごとの、店全体の最終販売
    sts.forEach((st, n) => {
      if (day != null) {
        const [c, dr, prof, nd] = rs.slice(n * 4, n * 4 + 4);
        const C = c[0] ? hi.get(Number(c[0].c)) ?? null : null;
        close.set(st, C);
        if (C == null) return;
        const dm = new Map<number, [number, number][]>();
        for (const r of dr) { const k = Number(r.k), x = hi.get(Number(r.x)); if (x == null) continue; let a = dm.get(k); if (!a) dm.set(k, (a = Array.from({ length: NH }, () => [0, 0] as [number, number]))); a[x][0] += Number(r.q); a[x][1] += Number(r.a); }
        const pm = new Map<number, number[]>();
        for (const r of prof) { const k = Number(r.k), x = hi.get(Number(r.x)); if (x == null) continue; let a = pm.get(k); if (!a) pm.set(k, (a = Array(NH).fill(0))); a[x] += Number(r.q); }
        const refN = new Map(nd.map((r) => [Number(r.k), Number(r.n)]));
        const flag = new Map(soCalc(dm, pm, C, ds.hours, Infinity, refN).map((r) => [r.i, r]));
        for (const r of flag.values()) hits.push({ st, d: day, i: r.i, L: r.L, ex: r.ex, yen: r.yen });
        // その日に売れた単品すべて（疑いの無いものも並べる）
        for (const [i, hs] of dm) {
          // 画面に出す数量は差し引き（表と同じ）。推定（soCalc）は、プラスの時台の数量を使う（別の数字。lib/stockout.ts）
          let qq = 0, aa = 0, L = -1;
          hs.forEach(([x, y], k) => { aa += y; qq += x; if (x > 0) L = k; });
          if (L < 0) continue;
          const f = flag.get(i);
          rows.push({ kind: 'day', st, i, q: qq, a: aa, ex: f?.ex ?? 0, yen: f?.yen ?? 0, ref: f?.ref, L, C, hq: hs.map(([x]) => x) });
        }
      } else {
        const [c, r] = rs.slice(n * 2, n * 2 + 2);
        const cl = new Map<number, number>();
        c.forEach((z) => { const k = hi.get(Number(z.c)); if (k != null) cl.set(Number(z.d), k); });
        const days = new Map<number, Map<number, [number, number][]>>();
        const sold = new Map<number, Set<number>>();
        const qt = new Map<number, number>(), at = new Map<number, number>();
        for (const z of r) {
          const d = Number(z.d), k = Number(z.k), x = hi.get(Number(z.x)); if (x == null) continue;
          let m = days.get(d); if (!m) days.set(d, (m = new Map()));
          let a = m.get(k); if (!a) m.set(k, (a = Array.from({ length: NH }, () => [0, 0] as [number, number])));
          a[x][0] += Number(z.q); a[x][1] += Number(z.a);
          if (Number(z.q) > 0) { let sd = sold.get(k); if (!sd) sold.set(k, (sd = new Set())); sd.add(d); }
          qt.set(k, (qt.get(k) || 0) + Number(z.q)); at.set(k, (at.get(k) || 0) + Number(z.a));
        }
        const dd = soDaily(days, cl, ds.hours);
        const by = new Map<number, SumRow>();
        for (const x of dd.rows) {
          hits.push({ st, d: x.d, i: x.i, L: x.L, ex: x.ex, yen: x.yen });
          let g = by.get(x.i);
          if (!g) by.set(x.i, (g = { kind: 'sum', st, i: x.i, q: qt.get(x.i) || 0, a: at.get(x.i) || 0, ex: 0, yen: 0, ref: (dd.sold.get(x.i) || 1) - 1, days: [], sold: sold.get(x.i) ?? new Set() }));
          g.days.push(x.d); g.ex += x.ex; g.yen += x.yen;
        }
        for (const g of by.values()) g.days.sort((a, b) => a - b);
        // 期間に売れた単品すべて（疑いの無いものも並べる）
        for (const [i, sd] of sold) rows.push(by.get(i) ?? { kind: 'sum', st, i, q: qt.get(i) || 0, a: at.get(i) || 0, ex: 0, yen: 0, days: [], sold: sd });
      }
    });
    return { rows, close, hits };
  });

  const scn = scope ? nodeName(ds, scope) : '全部門';
  const stTxt = vstore < 0 ? '全店' : ds.stores[vstore] + '店';
  // items＝売れた単品すべて、all＝そのうち売り逃しの疑いのあるもの（金額の多い順）
  const items = q.data?.rows;
  const all = useMemo(() => (items ?? []).filter((r) => r.ex > 0).sort((a, b) => b.yen - a.yen), [items]);
  const sumEx = all.reduce((a, r) => a + r.ex, 0), sumYen = all.reduce((a, r) => a + r.yen, 0);
  const nItems = new Set(all.map((r) => r.i)).size; // 全店のときは同じ商品が店ごとに行になるので、品数は商品で数える
  const C1 = day != null && sts.length === 1 ? q.data?.close.get(sts[0]) : undefined;
  const openKey = s.st != null && s.it != null ? `${s.st}:${s.it}` : '';
  // まとめ方：開いている階層より下の、カテゴリー（部門・ライン・クラス）ごとの合計か、単品（商品）ごとか。
  // 選んでいなければ、品数が少ないときは単品、多いときは1つ下のカテゴリーから（全体をつかんでから中へ入る）
  const minLv = Math.min(v.path.length, 3);
  const lv = s.lv != null && s.lv >= minLv && s.lv <= 3 ? s.lv : all.length <= 5 ? 3 : minLv;
  const groups = useMemo(() => {
    if (lv >= 3) return [];
    const m = new Map<number, { id: number; items: Set<number>; ex: number; yen: number }>();
    for (const r of all) {
      let id = r.i;
      for (let l = 3; l > lv; l--) id = ds.levels[l][id][1];
      let g = m.get(id);
      if (!g) m.set(id, (g = { id, items: new Set(), ex: 0, yen: 0 }));
      g.items.add(r.i); g.ex += r.ex; g.yen += r.yen;
    }
    return [...m.values()].sort((a, b) => b.yen - a.yen);
  }, [all, lv, ds]);
  // 「いつ」：何時台に止まるものが多いか。日ごと・週ごと（期間の最後の日から7日ずつ）に並べる
  const vw = s.vw === 'when' ? 'when' : 'list';
  const hits = q.data?.hits ?? [];
  const wg = s.wg ?? (pd.length > 14 ? 'w' : 'd');
  const when = useMemo(() => {
    if (!hits.length) return null;
    const no = (d: number) => { const y = ds.dates[d].ymd; return Date.UTC(+y.slice(0, 4), +y.slice(5, 7) - 1, +y.slice(8, 10)) / 86400000; };
    const lo = Math.min(...hits.map((h) => h.L)), hi2 = Math.max(...hits.map((h) => h.L));
    const cols = Array.from({ length: hi2 - lo + 1 }, (_, k) => lo + k);
    const last = no(pd[pd.length - 1]);
    const wk = (d: number) => Math.floor((last - no(d)) / 7);
    const tot = stopCounts(hits, NH, () => 0).get(0)!;
    const by = stopCounts(hits, NH, wg === 'w' ? wk : (d) => d);
    const md = (d: number) => ds.dates[d].label.replace(/\(.*$/, '');
    const groups = wg === 'w'
      ? [...new Set(pd.map(wk))].sort((a, b) => b - a).map((k) => { const ds2 = pd.filter((d) => wk(d) === k); return { key: k, label: `${md(ds2[0])}〜${md(ds2[ds2.length - 1])}`, dates: ds2 }; })
      : pd.map((d) => ({ key: d, label: ds.dates[d].label, dates: [d] }));
    const rows = groups.map((g) => { const c = by.get(g.key) ?? Array(NH).fill(0); return { ...g, counts: cols.map((k) => c[k]), total: cols.reduce((a, k) => a + c[k], 0) }; });
    return { cols, tot, rows, mx: Math.max(1, ...rows.flatMap((r) => r.counts)) };
  }, [hits, wg, pd, ds, NH]);
  const [barPk, setBarPk] = useState<number | null>(null);
  const [cellPk, setCellPk] = useState<{ r: number; c: number } | null>(null);
  const hl2 = (k: number) => hn(ds.hours[k]);
  // 単品の並び：1つ下の階層（カテゴリー）ごとに分け、カテゴリーも単品も売上の多い順。疑いだけに絞ることもできる
  const only = s.only === true;
  const nAll = useMemo(() => new Set((items ?? []).map((r) => r.i)).size, [items]);
  const lineup = useMemo(() => {
    const base = (only ? all : items ?? []).slice().sort((a, b) => b.a - a.a);
    type G = { id: number | null; name: string; rows: Row[]; n: number; a: number; yen: number };
    const m = new Map<number | null, G>();
    for (const r of base) {
      let id: number | null = null;
      if (minLv < 3) { let x = r.i; for (let l = 3; l > minLv; l--) x = ds.levels[l][x][1]; id = x; }
      let g = m.get(id);
      if (!g) m.set(id, (g = { id, name: id != null ? ds.levels[minLv][id][0] : '', rows: [], n: 0, a: 0, yen: 0 }));
      g.rows.push(r); g.n++; g.a += r.a; g.yen += r.yen;
    }
    const groups = [...m.values()].sort((a, b) => b.a - a.a);
    // 出すのは MAX 件まで（カテゴリーの順に詰める）
    let left = MAX;
    const shown = groups.map((g) => { const rows = g.rows.slice(0, Math.max(0, left)); left -= rows.length; return { ...g, rows }; }).filter((g) => g.rows.length);
    return { groups: shown, rest: base.length - shown.reduce((a2, g) => a2 + g.rows.length, 0) };
  }, [items, all, only, minLv, ds]);
  const crumb = [{ n: '全部門', path: [] as number[] }, ...v.path.map((id, l) => ({ n: ds.levels[l][id][0], path: v.path.slice(0, l + 1) }))];
  const graph = (r: Row) => onOpenCell({ node: [3, r.i], store: r.st, sel: psel, hours: ds.hours.slice() });

  // 最終販売を調べる（商品と店全体の最終販売を並べて、根拠を見る道具）。中身は今までと同じ
  if (s.tab === 'close') {
    const st0 = s.st ?? sts[0], d0 = s.d != null && pd.includes(s.d) ? s.d : pd[pd.length - 1];
    return (
      <Shell titleId={titleId} title={<b id={titleId}>最終販売を調べる</b>} sub={d0 != null ? `${ds.stores[st0]}店・${ds.dates[d0].label}` : ''} onClose={onClose}>
        <button className="tsl sobk" onClick={() => upd({ tab: 'list' })}><i aria-hidden="true">‹</i><span>売り逃していそうな商品に戻る</span></button>
        {vstore < 0 && <div className="seg">{ds.stores.map((x, i) => <button key={i} aria-pressed={i === st0} onClick={() => upd({ st: i })}>{x}店</button>)}</div>}
        {pd.length > 1 && <div className="sodays">{pd.map((x) => <button key={x} aria-pressed={x === d0} onClick={() => upd({ d: x })}>{ds.dates[x].label}</button>)}</div>}
        {d0 != null && <LastSale st={st0} d={d0} pd={pd} it={s.it ?? all[0]?.i ?? null} mode={s.lsm ?? 'g'} onMode={(m) => upd({ lsm: m })} onPick={(i, x) => upd({ it: i, d: x, lsm: 'g' })} onItem={(i) => upd({ it: i })} onDay={(x) => upd({ d: x })} onStockout={() => upd({ tab: 'list' })} />}
        <h4 className="soh4">店全体の最終販売（店×日）</h4>
        <CloseTable pd={pd} st={st0} d={d0 ?? null} onPick={(st2, d2) => upd({ st: st2, d: d2 })} />
      </Shell>
    );
  }

  return (
    <Shell titleId={titleId} title={<b id={titleId}>{vw === 'when' && all.length > 0 ? 'いつ売り逃していそうか' : lv < 3 && all.length > 0 ? 'どこで売り逃していそうか' : '売り逃していそうな商品'}</b>} sub={`${scn}・${stTxt}・${periodLabel(ds, v.period, v.from, v.to)}・終日${v.h1 != null ? `（時間帯の指定 ${hourLabel(v.h1, v.h2)} は使わず、終日の売れ方で調べます）` : ''}`} onClose={onClose} busy={q.loading}>
      {v.path.length > 0 && (
        <div className="crumb sobcr" aria-label="見ている階層">{crumb.map((c, j) => (
          <span key={j}>{j > 0 && <i>›</i>}<button aria-current={j === crumb.length - 1 || undefined} onClick={() => { if (j < crumb.length - 1) { upd({ lv: undefined, st: null, it: null }); set({ path: c.path, flat: null }); } }}>{c.n}</button></span>
        ))}</div>
      )}
      {!ok && <p className="son">日付を1日か、5日以上の期間にすると出ます（ふだんの売れ方と比べるため）</p>}
      <SqlNote q={q} />
      {ok && q.data && (
        <>
          {C1 === null ? <p className="son">この日は、この店の販売記録がありません（データが無いので判断できません）</p> : (
            <p className="gbk">売り逃しの疑い <b>{nItems}品</b>{all.length > 0 && <>・あわせて約{Math.round(sumEx).toLocaleString()}点（約{money(sumYen, v.unit)}）</>}{C1 != null && <>・店は{hn(ds.hours[C1])}まで販売</>}</p>
          )}
          {C1 !== null && !(items?.length) && <p className="son">この範囲で売れた商品がありません</p>}
          {vw === 'when' && !when && <p className="son">早く売れなくなった売れ筋は、見つかりませんでした</p>}
          {(items?.length ?? 0) > 0 && (
            <div className="gbq sobv" role="group" aria-label="見方">
              <button aria-pressed={vw === 'list'} onClick={() => upd({ vw: 'list' })}>どこで</button>
              <button aria-pressed={vw === 'when'} onClick={() => upd({ vw: 'when' })}>いつ（何時台に止まるか）</button>
            </div>
          )}
          {vw === 'when' && when && (() => {
            const n = when.cols.length, total = when.cols.reduce((a, k) => a + when.tot[k], 0);
            let pk = 0; when.cols.forEach((k, j) => { if (when.tot[k] > when.tot[when.cols[pk]]) pk = j; });
            const bp = barPk != null && barPk < n ? barPk : null;
            const cp = cellPk && when.rows[cellPk.r] && cellPk.c < n ? cellPk : null;
            const cr = cp ? when.rows[cp.r] : null;
            const jump = (dates: number[]) => { upd({ vw: 'list', st: null, it: null }); changeView(dates.length === 1 ? `${ds.dates[dates[0]].label}にしました` : `${cr!.label}にしました`, () => set(dates.length === 1 ? { period: `d:${dates[0]}` } : { period: 'custom', from: dates[0], to: dates[dates.length - 1] })); };
            return (
              <>
                <section className="ch gb">
                  <h4>何時台に止まるものが多いか<small>{day != null ? '品数' : '延べの件数（商品×日）'}</small></h4>
                  <p className="gbs">{bp != null
                    ? <><b>{hl2(when.cols[bp])}</b>で止まる　{when.tot[when.cols[bp]]}件（全体の{total ? Math.round((when.tot[when.cols[bp]] / total) * 100) : 0}%）</>
                    : <>いちばん多いのは <b>{hl2(when.cols[pk])}</b>（{when.tot[when.cols[pk]]}件・全体の{total ? Math.round((when.tot[when.cols[pk]] / total) * 100) : 0}%）</>}</p>
                  <Bars n={n} value={(j) => when.tot[when.cols[j]]} on={() => true} tick={(j) => (n > 10 && j % 2 ? '' : String(ds.hours[when.cols[j]] >= 24 ? ds.hours[when.cols[j]] - 24 : ds.hours[when.cols[j]]))}
                    yfmt={(x) => Math.round(x).toLocaleString()} unit="件" cap={(x) => String(Math.round(x))} peek={bp} onPeek={setBarPk} onNarrow={(_a, b) => setBarPk(b)} label="止まった時台ごとの件数（左右の矢印で読む）" />
                </section>
                {day == null && (
                  <section className="ch gb">
                    <h4>{wg === 'w' ? '週ごと' : '日ごと'}に並べる<small>濃いほど、その時台に止まるものが多い</small></h4>
                    <div className="gbt sobl" role="tablist" aria-label="並べ方">
                      <button role="tab" aria-selected={wg === 'd'} onClick={() => { setCellPk(null); upd({ wg: 'd' }); }}>日ごと</button>
                      <button role="tab" aria-selected={wg === 'w'} onClick={() => { setCellPk(null); upd({ wg: 'w' }); }}>週ごと</button>
                    </div>
                    <p className="gbs sgp" aria-live="polite">{cr && cp ? <><b>{cr.label}</b>・{hl2(when.cols[cp.c])}で止まる　{cr.counts[cp.c]}件（この{wg === 'w' ? '週' : '日'}の計 {cr.total}件）<button className="nar" onClick={() => jump(cr.dates)}>{wg === 'w' ? 'この週を見る' : 'この日を見る'}</button></> : '　'}</p>
                    <div className="sgr" style={{ gridTemplateColumns: `minmax(64px, 26%) repeat(${n}, minmax(0, 1fr)) 36px` }}>
                      <span className="h" /><>{when.cols.map((k, j) => <span key={k} className="h">{n > 10 && j % 2 ? '' : ds.hours[k] >= 24 ? ds.hours[k] - 24 : ds.hours[k]}</span>)}</><span className="h">計</span>
                      {when.rows.map((r, ri) => (
                        <div key={r.key} className="row" style={{ display: 'contents' }}>
                          <span className="l">{r.label}</span>
                          {r.counts.map((c, ci) => (
                            <button key={ci} className={'c' + (cp && cp.r === ri && cp.c === ci ? ' on' : '')} disabled={!c} aria-label={`${r.label} ${hl2(when.cols[ci])} ${c}件`}
                              onClick={() => setCellPk(cp && cp.r === ri && cp.c === ci ? null : { r: ri, c: ci })}>{c > 0 && <i style={{ opacity: (0.12 + 0.88 * (c / when.mx)).toFixed(2) }} />}</button>
                          ))}
                          <span className="t">{r.total || ''}</span>
                        </div>
                      ))}
                    </div>
                  </section>
                )}
              </>
            );
          })()}
          {vw === 'list' && (items?.length ?? 0) > 0 && minLv < 3 && (
            <div className="gbt sobl" role="tablist" aria-label="まとめ方">
              {LV.map((n, l) => (l < minLv ? null : <button key={l} role="tab" aria-selected={lv === l} onClick={() => upd({ lv: l, st: null, it: null })}>{l === 3 ? '単品' : n}</button>))}
            </div>
          )}
          {vw === 'list' && lv < 3 && groups.length > 0 && (
            <ul className="gbr sobg" aria-label={`${LV[lv]}ごとの売り逃し`}>
              {groups.map((g) => {
                const name = ds.levels[lv][g.id][0];
                return (
                  <li key={g.id}>
                    <button onClick={() => { upd({ lv: undefined, st: null, it: null }); changeView(`${name}の中へ`, () => set({ path: chainOf(ds, lv, g.id), flat: null })); }}
                      aria-label={`${name}：${g.items.size}品、約${Math.round(g.ex)}点、約${money(g.yen, v.unit)}。押すと中へ`}>
                      <span className="n">{name}</span>
                      <span className="t"><i style={{ width: `${Math.max(1, (g.yen / (groups[0].yen || 1)) * 100)}%` }} /></span>
                      <b>約{money(g.yen, v.unit)}</b>
                      <em>{g.items.size}品・約{Math.round(g.ex).toLocaleString()}点</em>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          {vw === 'list' && lv >= 3 && (
            <>
              <div className="gbq sobo" role="group" aria-label="並べる単品">
                <button aria-pressed={!only} onClick={() => upd({ only: false, st: null, it: null })}>売れた単品すべて {nAll}</button>
                <button aria-pressed={only} onClick={() => upd({ only: true, st: null, it: null })}>疑いだけ {nItems}</button>
              </div>
              {lineup.groups.map((g) => (
                <section key={g.id ?? 'all'} className="sobsec">
                  {g.id != null && (
                    <h4 className="sobgh">
                      <button onClick={() => { upd({ lv: undefined, st: null, it: null }); changeView(`${g.name}の中へ`, () => set({ path: chainOf(ds, minLv, g.id!), flat: null })); }}>{g.name} ›</button>
                      <small>{g.n}品{g.yen > 0 ? `・売り逃し 約${money(g.yen, v.unit)}` : ''}</small>
                    </h4>
                  )}
                  <p className="sobx soba" aria-hidden="true">{day != null
                    ? <><span>{ds.hours[0]}時</span><span>数字＝販売数の30・50・80%に届く時台　×＝最後に売れた時台</span><span>{ds.hours[NH - 1] >= 24 ? `翌${ds.hours[NH - 1] - 24}` : ds.hours[NH - 1]}時</span></>
                    : <><span>{ds.dates[pd[0]].label.replace(/\(.*$/, '')}</span><span>帯＝日ごと（赤＝早く止まった日）</span><span>{ds.dates[pd[pd.length - 1]].label.replace(/\(.*$/, '')}</span></>}</p>
                  <ul className="sob cmpct">
                    {g.rows.map((r) => {
                      const key = `${r.st}:${r.i}`, on = openKey === key, bad = r.ex > 0;
                      const name = ds.levels[3][r.i][0], stn = sts.length > 1 ? `・${ds.stores[r.st]}店` : '';
                      const lost = bad ? <>・売り逃し 約{Math.round(r.ex).toLocaleString()}点（約{money(r.yen, v.unit)}）</> : null;
                      return (
                        <li key={key} className={(on ? 'on' : '') + (bad ? ' bad' : '')}>
                          <button className="sobr" aria-expanded={on} onClick={() => upd(on ? { st: null, it: null } : { st: r.st, it: r.i })}>
                            <span className="sobh">
                              <span className="nm"><b>{name}</b>
                                {r.kind === 'day'
                                  ? <span>{bad ? <em>{hn(ds.hours[r.L])}で止まる</em> : <>{hn(ds.hours[r.L])}まで販売</>}{lost}{bad && sts.length > 1 && <>・店は{hn(ds.hours[r.C])}まで</>}{stn}</span>
                                  : <span>{bad ? <em>売れた{r.sold.size}日のうち{r.days.length}日で早く止まる</em> : <>売れた{r.sold.size}日</>}{lost}{stn}</span>}
                              </span>
                              <span className="lo"><b>{Math.round(r.q).toLocaleString()}点</b><small>{money(r.a, v.unit)}</small></span>
                            </span>
                            {r.kind === 'day' ? <HourStrip hours={ds.hours} hq={r.hq} L={r.L} C={r.C} bad={bad} axis={false} /> : <DayStrip ds={ds} dates={pd} bad={r.days} sold={r.sold} axis={false} />}
                          </button>
                          {on && <Detail r={r} pd={pd} day={day} onGraph={() => graph(r)}
                            onDay={(d) => changeView(`${ds.dates[d].label}にしました`, () => set({ period: `d:${d}` }))} />}
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ))}
              {lineup.rest > 0 && <p className="gbn">ほか{lineup.rest}件は出していません（売上の多い順に{MAX}件まで。カテゴリーの名前を押して中へ入ると、その中の単品が並びます）</p>}
            </>
          )}
        </>
      )}
      <details className="sobd">
        <summary>判定のしかた</summary>
        <p>その日の「店全体の最終販売」（店ごとに、全商品のうち最後に売れた時台。営業時間ではありません）より2時間以上早く売れなくなった売れ筋{scope ? `（${LV[scope[0]]}「${scn}」の中）` : ''}を出しています。「約○点」は、ふだんの時間の売れ方（{day != null ? '前後の日' : '期間のほかの日'}）から見て、止まったあと店全体の最終販売までに売れたはずの数。金額はその日の単価を掛けたものです。</p>
        <p>売り切れの「疑い」です。棚替え・予約品・終売でも同じ形になります。</p>
      </details>
      <button className="tsl" onClick={() => upd({ tab: 'close' })}><span>最終販売を調べる<small>商品と店全体を並べて見る</small></span><i aria-hidden="true">›</i></button>
    </Shell>
  );
}

/** 1日の帯：売れた時台（濃いほど多い）・止まってから店全体の最終販売までの時台（赤）・それより後（うすい） */
function HourStrip({ hours, hq, L, C, bad, axis = true }: { hours: number[]; hq: number[]; L: number; C: number; /** 売り逃しの疑いがある（止まってからの時台を赤く） */ bad: boolean; /** 帯の下に両端の時刻を出す */ axis?: boolean }) {
  const mx = Math.max(1, ...hq);
  const lb = (h: number) => (h >= 24 ? `翌${h - 24}時` : `${h}時`);
  // 印：その日の販売数の30%・50%・80%に届く時台（下の数字）と、最後に売れた時台（×）
  const mk = marksOf(hq, hq); // 売り切れの帯は数量で数える
  return (
    <>
      <span className="sobs mk" aria-hidden="true">{hours.map((h, k) => (
        <span key={h} className="c">
          <span className="bx">
            {k > C ? <i className="z" /> : hq[k] < 0 ? <i className="n" /> : k > L ? <i className={bad ? 'x' : ''} /> : hq[k] > 0 ? <i className="s" style={{ opacity: (0.3 + 0.7 * (hq[k] / mx)).toFixed(2) }} /> : <i />}
            {k === L && <b>×</b>}
          </span>
          <u>{mk.at.get(k)?.map((p) => <s key={p}>{p}</s>)}</u>
        </span>
      ))}</span>
      {axis && <span className="sobx" aria-hidden="true"><span>{lb(hours[0])}</span><span>{lb(hours[hours.length - 1])}</span></span>}
    </>
  );
}

/** 日ごとの帯：早く止まった日（赤）・ふつうに売れた日（青）・売れていない日（うすい） */
function DayStrip({ ds, dates, bad, sold, axis = true }: { ds: { dates: { label: string }[] }; dates: number[]; bad: number[]; sold: Set<number>; axis?: boolean }) {
  const b = new Set(bad);
  const lb = (d: number) => ds.dates[d].label.replace(/\(.*$/, '');
  return (
    <>
      <span className={'sobs' + (dates.length > 31 ? ' dense' : '')} aria-hidden="true">{dates.map((d) => <i key={d} className={b.has(d) ? 'bad' : sold.has(d) ? 's' : ''} />)}</span>
      {axis && <span className="sobx" aria-hidden="true"><span>{lb(dates[0])}</span><span>{lb(dates[dates.length - 1])}</span></span>}
    </>
  );
}

/** 行を開いた中：この商品は、ふだん何日くらい早く止まるか（1日のときは前後の日、期間のときはその期間）。その日・グラフへの入口 */
function Detail({ r, pd, day, onGraph, onDay }: { r: Row; pd: number[]; day: number | null; onGraph: () => void; onDay: (d: number) => void }) {
  const ds = useApp((s) => s.ds)!;
  const tds = useMemo(() => (day != null ? trendDates(pd, day, ds.dates.length) : pd), [pd, day, ds]);
  const t = useItemTrend(r.st, r.i, tds);
  const pts = t.data ?? [];
  const bad = pts.filter((p) => (p.gap ?? 0) >= 2), act = pts.filter((p) => p.l != null).length;
  const nBad = r.kind === 'sum' ? r.days.length : bad.length, nAct = r.kind === 'sum' ? r.sold.size : act;
  return (
    <div className="sobt">
      {t.error && <p className="err">集計できませんでした：{t.error}</p>}
      {!t.data && !t.error && <p className="mut">集計中…</p>}
      {t.data && (
        <>
          {day != null && (
            <>
              <p>{ds.dates[tds[0]].label}〜{ds.dates[tds[tds.length - 1]].label}の、売れた{act}日のうち <b>{bad.length}日</b> は、店より2時間以上早く止まっている</p>
              <DayStrip ds={ds} dates={tds} bad={bad.map((p) => p.d)} sold={new Set(pts.filter((p) => p.l != null).map((p) => p.d))} />
            </>
          )}
          {/* 言うのは事実まで。回数だけでは「発注量が少ない」のか「その日だけ需要が多かった」のかは区別できない */}
          {day == null && <p>売れた{nAct}日のうち <b>{nBad}日</b> は、店より2時間以上早く止まっている</p>}
          <p className="rd2">売り逃しの数と金額は、ほかの売れた日{r.ref != null ? `（比べるのに使えた日 ${r.ref}日）` : ''}の売れ方から出した目安です。早く止まった理由（発注量が少ない・その日だけよく売れた・売り場に出ていなかった など）は、この数字だけでは分かりません。</p>
          {day == null && r.kind === 'sum' && r.days.length > 0 && (
            <div className="sobc" role="group" aria-label="早く止まった日（押すとその日へ）">
              {r.days.slice(-8).map((d) => <button key={d} onClick={() => onDay(d)}>{ds.dates[d].label}</button>)}
            </div>
          )}
        </>
      )}
      <div className="sobtn"><button onClick={onGraph}>この商品のグラフ</button></div>
    </div>
  );
}
