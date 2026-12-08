// 構成比の場所：ふだんは構成比の帯。表の形によって、合うものに切り替える
//  ・列が日別（5日以上）→ 日ごとの構成比（100% の柱）
//  ・列が店舗（全店・2店以上）→ 店舗比較（構成の棒＋時間帯の形）
//  ・商品（20件以上）→ 構成比／ABC／値引 を切り替え
import { dash, discRate as mDisc, pct, pctFine, shapeOk, shareBy } from '../lib/metrics';
import { useMemo, useRef } from 'react';
import { useSql } from '../data/useSql';
import { useApp, LV } from '../state/store';
import { colLabelOf, effectiveEx, type TableData } from '../lib/agg';
import { GRAIN_LABEL, dateCols } from '../lib/grain';
import { hn } from '../lib/period';
import { selOfView } from '../lib/datesel';
import { exWhere, nodeWhere } from '../lib/scope';
import { datesW } from '../lib/sql';
import { selWhere } from '../lib/cond';
import { abcOf } from '../lib/abc';
import { money } from '../lib/fmt';
import { OTHER, deptColors } from './SalesTable';
import { changeView } from './toast';
import { SqlNote } from './SqlNote';
import { useState } from 'react';
import { useLongPress } from './useLongPress';
import { tapRow } from './a11y';

// 店の色（構成の色・累積のオレンジ・値引の黄色とは別にする）
const STC = ['#64748b', '#6f8cff', '#d946ef', '#ca8a04']; // 明るい画面でも暗い画面でも見える中間の明るさ

export function Band({ data, colors, onTap, onPeek, onCell }: {
  data: TableData; colors: Map<number, string>;
  /** 行（項目）をタップ：中へ／商品ならグラフ */ onTap: (id: number) => void;
  onPeek: (id: number) => void;
  /** 列のマス（合計行）を開く */ onCell: (rowId: number | null, colKey: number | null) => void;
}) {
  const ds = useApp((s) => s.ds)!;
  const v = useApp((s) => s.v);
  const set = useApp((s) => s.set);
  const box = useRef<HTMLElement>(null);
  const lp = useLongPress(box, '[data-id]', (b) => onPeek(Number(b.dataset.id)));
  const tap = (id: number) => { if (!lp.fired()) onTap(id); };
  const lvl = data.level;
  const mm = v.metric === 'q' ? 'q' : 'a';
  // 値は差し引きのまま（マイナスを 0 にしない。lib/net.ts）
  const val = (c: { 0: number; 1: number } | undefined) => (c ? (mm === 'q' ? c[0] : c[1]) : 0);
  const live = data.rows.filter((r) => !r.ex);

  // ふだんの帯（上位7件＋他）
  // 構成比：分母を作る項目（今の行すべて）にマイナスがあれば出さない（p は null。帯は描かず、凡例は「—」。PR #66 レビュー R66b-01）
  const { band, bandOk, bandT } = useMemo(() => {
    const all = live.map((r) => [r.id, val(r.t)] as [number, number]).filter((x) => x[1] !== 0);
    const T = all.reduce((a, b) => a + b[1], 0);
    const ok = shapeOk(all.map((x) => x[1]));
    const rows = all.filter((x) => x[1] > 0).sort((a, b) => b[1] - a[1]);
    const p = (x: number) => shareBy(x, T, ok);
    const top = rows.slice(0, 7).map(([id, x]) => ({ id, x, p: p(x), c: colors.get(id) || OTHER, n: ds.levels[lvl][id][0] }));
    const rest = all.length - top.length, rx = rows.slice(7).reduce((a, b) => a + b[1], 0);
    return { band: rest > 0 ? [...top, { id: -1, x: rx, p: p(rx), c: OTHER, n: `他 ${rest}件` }] : top, bandOk: ok, bandT: T };
  }, [data, colors, mm]); // eslint-disable-line react-hooks/exhaustive-deps
  const top = band.filter((g) => g.id >= 0);

  const daily = v.axis === 'date' && data.colKeys.length >= 5;
  const isStore = v.axis === 'store' && v.store < 0 && data.colKeys.length >= 2;
  const isItem = lvl === 3 && live.length >= 20;
  const cv = isItem ? v.cv : 'band';
  const mLabel = mm === 'q' ? '数量' : '金額';

  let title: React.ReactNode = `${LV[lvl]}の構成比（${mLabel}）`;
  let body: React.ReactNode = null;

  if (isItem && cv === 'abc') {
    title = <>商品のABC・金額{v.abc ? <b className="abcon">{v.abc}だけ表示中 <button aria-label="ABCの絞り込みを外す" onClick={() => changeView('ABCの絞り込みを外しました', () => set({ abc: null }))}>×</button></b> : '（範囲をタップで表を絞り込み）'}</>;
    body = <AbcView items={live.map((r) => ({ id: r.id, v: r.t[1] }))} on={v.abc} onPick={(k) => changeView(v.abc === k ? 'ABCの絞り込みを外しました' : `表をABCの${k}だけにしました`, () => set({ abc: v.abc === k ? null : k }))} />;
  } else if (isItem && cv === 'disc') {
    title = '値引率×売上金額（点をタップでその商品）';
    body = <DiscView ds={ds} rows={live} onPick={(id) => onCell(id, null)} />;
  } else if (isStore) {
    title = `店舗比較（${LV[lvl]}の構成・${mLabel}）`;
    body = <StoreView data={data} top={top} val={val} />;
  } else if (daily) {
    title = `${LV[lvl]}の構成比（${GRAIN_LABEL[dateCols(ds, v)?.g ?? 'd']}・${mLabel}）　タップで選ぶ`;
    // 列の並べ方が変わったら、選んでいた柱を引き継がない（UI73-05）
    body = <DailyCols key={data.colKeys.join() + (dateCols(ds, v)?.g ?? 'd')} data={data} top={top} val={val} live={live} onOpen={(k) => onCell(null, k)} />;
  } else {
    body = bandOk
      ? <div className="cmpb">{band.map((g) => <button key={g.id} data-id={g.id < 0 ? undefined : g.id} style={{ flex: g.x, background: g.c }} disabled={g.id < 0} aria-label={`${g.n} ${pct(g.p)}`} onClick={() => tap(g.id)} />)}</div>
      : <p className="cxn">差し引きの合計 {mm === 'q' ? `${Math.round(bandT).toLocaleString()}点` : money(bandT, v.unit)}。マイナス（返品など）の項目があるため、構成比は出していません（算出対象外）。</p>;
  }
  const showLegend = !(isItem && cv !== 'band');

  // 出すのは、店舗比較・商品の ABC／値引 のときだけ（グラフの画面の先頭）。ふだんの構成比と日ごとの柱は、下の内訳・日別のグラフと重なるので出さない
  if (band.length < 2 || (!isStore && !isItem)) return <section className="cmp" ref={box} hidden />;
  return (
    <section className="cmp" ref={box}>
      {isItem && (
        <div className="cmptab">{([['band', '構成比'], ['abc', 'ABC'], ['disc', '値引']] as const).map(([k, l]) => (
          <button key={k} aria-pressed={cv === k} onClick={() => { if (k === v.cv) return; if (v.abc && k !== 'abc') changeView('ABCの絞り込みを外しました', () => set({ cv: k, abc: null })); else set({ cv: k }); }}>{l}</button>
        ))}</div>
      )}
      <div className="cmph">{title}</div>
      {body}
      {showLegend && (
        <div className="cmpl">{band.map((g) => <button key={g.id} data-id={g.id < 0 ? undefined : g.id} disabled={g.id < 0} onClick={() => tap(g.id)}><i style={{ background: g.c }} />{g.n}<b>{dash(g.p, () => pctFine(g.p))}</b></button>)}</div>
      )}
    </section>
  );
}

function AbcView({ items, on, onPick }: { items: { id: number; v: number }[]; on: string | null; onPick: (k: 'A' | 'B' | 'C') => void }) {
  const key = items.map((x) => x.id + ':' + Math.round(x.v)).join(',');
  const { cum, nA, nB, N, out } = useMemo(() => abcOf(items), [key]); // eslint-disable-line react-hooks/exhaustive-deps
  if (N < 2) return null;
  const W = 340, L = 30, R = 6, T0 = 6, B = 18, Ht = 130, x = (i: number) => L + ((W - L - R) * i) / (N - 1), y = (c: number) => T0 + (Ht - T0 - B) * (1 - c);
  const st = Math.max(1, Math.ceil(N / 300));
  const z: ['A' | 'B' | 'C', number, number][] = [['A', 0, nA], ['B', nA, nB], ['C', nB, N]];
  const pts: string[] = [];
  for (let i = 0; i < N; i += st) pts.push(`${x(i)},${y(cum[i])}`);
  pts.push(`${x(N - 1)},${y(cum[N - 1])}`);
  return (
    <>
      <svg className="tsv" viewBox={`0 0 ${W} ${Ht}`} role="group" aria-label="ABC">
        {[0, 0.5, 0.8, 1].map((c) => <g key={c}><line x1={L} x2={W - R} y1={y(c)} y2={y(c)} className="tg" strokeDasharray={c === 0.8 ? '3 3' : undefined} /><text x={L - 3} y={y(c) + 3} textAnchor="end" className="tax">{c * 100}%</text></g>)}
        {z.map(([k, a, b]) => {
          const x0 = x(Math.max(0, a - 0.5)), x1 = x(Math.min(N - 1, b - 0.5));
          return <rect key={k} x={x0} y={T0} width={Math.max(2, x1 - x0)} height={Ht - T0 - B} className={'abz' + (on === k ? ' on' : '')} aria-label={`${k}：${b - a}品`} {...tapRow(() => onPick(k))} />;
        })}
        <polyline points={pts.join(' ')} fill="none" stroke="#ff7a45" strokeWidth={2.2} pointerEvents="none" />
        {z.map(([k, a, b]) => <text key={k} x={(x(Math.max(0, a - 0.5)) + x(Math.min(N - 1, b - 0.5))) / 2} y={T0 + (k === 'A' ? 44 : 70)} textAnchor="middle" className="abt" pointerEvents="none">{k} {b - a}品</text>)}
        {[0, 0.5, 1].map((p) => <text key={p} x={x((N - 1) * p)} y={Ht - 4} textAnchor={p === 0 ? 'start' : p === 1 ? 'end' : 'middle'} className="tax">{p === 1 ? N + '品' : Math.round(N * p)}</text>)}
      </svg>
      <p className="cxn">{N}品のうち<b>上位{nA}品（{pct(shareBy(nA, N, true), { digits: 0 })}）で売上の8割</b>。A＝欠品させない、C＝棚を絞る候補。</p>
      <p className="cxn">差し引きの売上がプラスの商品で分けています{out > 0 ? `（0円以下の${out}品は対象外）` : ''}。</p>
    </>
  );
}

function DiscView({ ds, rows, onPick }: { ds: { levels: [string, number, string][][] }; rows: TableData['rows']; onPick: (id: number) => void }) {
  const dsAll = useApp((s) => s.ds)!;
  const all = rows.map((r) => [r.id, r.t[1], mDisc(r.t).v] as const).filter((x): x is readonly [number, number, number] => x[1] > 0 && x[2] != null).sort((a, b) => b[1] - a[1]);
  const its = all.slice(0, 300);
  if (its.length < 2) return <p className="cxn">値引のある商品がありません</p>;
  // 部門をたどる
  const dept = (id: number) => { let x = id; for (let l = 3; l > 0; l--) x = ds.levels[l][x][1]; return x; };
  const W = 340, L = 40, R = 6, T = 6, B = 20, Ht = 180;
  const mr = Math.max(0.1, Math.min(0.6, Math.ceil(Math.max(...its.map((x) => x[2])) * 10) / 10));
  const lo = Math.log10(Math.max(1, Math.min(...its.map((x) => x[1])))), hi = Math.log10(Math.max(...its.map((x) => x[1]))) || 1;
  const x = (r: number) => L + ((W - L - R) * Math.max(0, Math.min(r, mr))) / mr;
  const y = (a: number) => T + (Ht - T - B) * (1 - (Math.log10(Math.max(1, a)) - lo) / (hi - lo || 1));
  // 部門の色：固定の対応表（全部門の帯と同じ色。色は部門について回る）
  const dmap = deptColors(dsAll);
  const dcol = (d: number) => dmap.get(d) ?? OTHER;
  const deps = [...new Set(its.map(([id]) => dept(id)))].sort((a, b) => (dmap.has(a) ? [...dmap.keys()].indexOf(a) : 99) - (dmap.has(b) ? [...dmap.keys()].indexOf(b) : 99));
  // 目盛り：1・2・5 × 10 のべき
  const ticks: number[] = [];
  for (let p = Math.floor(lo); p <= Math.ceil(hi); p++) for (const m of [1, 2, 5]) { const t = m * 10 ** p; const l = Math.log10(t); if (l >= lo - 1e-9 && l <= hi + 1e-9) ticks.push(t); }
  // 目盛りは表と同じ千円で
  const yl = (t: number) => (t / 1000).toLocaleString(undefined, { maximumFractionDigits: 1 });
  return (
    <>
      <svg className="tsv" viewBox={`0 0 ${W} ${Ht}`} role="group" aria-label="値引率と売上">
        {ticks.map((t) => <g key={t}><line x1={L} x2={W - R} y1={y(t)} y2={y(t)} className="tg" /><text x={L - 3} y={y(t) + 3} textAnchor="end" className="tax">{yl(t)}</text></g>)}
        {[0, 0.1, 0.2, 0.3, 0.4, 0.5].filter((r) => r <= mr + 1e-9).map((r) => <g key={r}><line x1={x(r)} x2={x(r)} y1={T} y2={Ht - B} className="tg" /><text x={x(r)} y={Ht - 5} textAnchor={r === 0 ? 'start' : Math.abs(r - mr) < 1e-9 ? 'end' : 'middle'} className="tax">{Math.round(r * 100)}%</text></g>)}
        {its.map(([id, a, r]) => <circle key={id} cx={x(r)} cy={y(a)} r={4.5} fill={dcol(dept(id))} fillOpacity={0.85} stroke={r > mr ? 'var(--ink)' : 'var(--zone)'} strokeWidth={r > mr ? 1.8 : 1.2} pointerEvents="none" />)}
        {/* 当たり判定は見た目より大きく（小さい点でも押せるように）。キーボードで止まるのは売上の上位30まで */}
        {its.map(([id, a, r], i) => (
          <circle key={'h' + id} cx={x(r)} cy={y(a)} r={11} fill="transparent" className="dpt"
            aria-label={`${ds.levels[3][id][0]} 値引率${pct({ v: r }, { digits: 1 })} ${money(a, 'k')}`} {...tapRow(() => onPick(id))} tabIndex={i < 30 ? 0 : -1} />
        )).reverse()}
      </svg>
      <div className="cxleg">{deps.map((d) => <span key={d}><i style={{ background: dcol(d) }} />{ds.levels[0][d][0]}</span>)}</div>
      <p className="cxn">右へ行くほど値引に頼って売れている。左上＝値引なしで売れる強い商品。縦は売上（千円・対数の目盛り）。</p>
      <p className="cxn">{all.length > its.length ? `売上の上位${its.length}品を表示（全${all.length}品）。` : `${its.length}品を表示。`}{its.some((z) => z[2] > mr) ? `横軸は${Math.round(mr * 100)}%まで。それより高い${its.filter((z) => z[2] > mr).length}品は右端に寄せています（白い縁）。` : ''}差し引きの売上がプラスで、値引率を出せる商品だけです。</p>
    </>
  );
}

function StoreView({ data, top, val }: { data: TableData; top: { id: number; c: string }[]; val: (c: { 0: number; 1: number } | undefined) => number }) {
  const ds = useApp((s) => s.ds)!;
  const v = useApp((s) => s.v);
  const ks = data.colKeys, live = data.rows.filter((r) => !r.ex);
  // 店の合計は差し引き（表と同じ）。val はマイナスを 0 にするので使わない
  const raw = (c: { 0: number; 1: number } | undefined) => (c ? (v.metric === 'q' ? c[0] : c[1]) : 0);
  const tot = ks.map((k) => live.reduce((a, r) => a + raw(r.c.get(k)), 0)), mx = Math.max(1, ...tot.map(Math.abs));
  const negIn = ks.map((k) => live.some((r) => raw(r.c.get(k)) < 0));
  // 店ごとの時間帯の形（各店の1日＝100%）
  const node = v.path.length ? nodeWhere([v.path.length - 1, v.path[v.path.length - 1]]) : [];
  const w = [datesW(selOfView(ds, v).dates), ...node, ...selWhere(v.sel), ...exWhere(ds, effectiveEx(ds, v))];
  const q = useSql([`SELECT store, h, sum(a)::DOUBLE AS a FROM facts WHERE ${w.join(' AND ')} GROUP BY 1, 2`], ([r]) => r);
  const hs = ds.hours, NH = hs.length;
  // 時間帯の形（各店の1日＝100%）：マイナスの時台がある店は、形を出さない（lib/net.ts）
  const sh = ks.map((k) => {
    const a = hs.map((h) => Number(q.data?.find((z) => Number(z.store) === k && Number(z.h) === h)?.a || 0));
    if (!shapeOk(a)) return null;
    const t = a.reduce((p, x) => p + x, 0);
    return a.map((x) => x / t);
  });
  const okSh = sh.filter((r): r is number[] => r != null);
  const my = Math.max(0.01, ...okSh.flat()) * 1.1;
  const W = 340, L = 30, R = 6, T = 6, B = 18, Ht = 120, x = (k: number) => L + ((W - L - R) * k) / Math.max(1, NH - 1), y = (u: number) => T + (Ht - T - B) * (1 - u / my);
  const out = (h: number) => v.h1 != null && v.h2 != null && (h < v.h1 || h > v.h2);
  let note: React.ReactNode = null;
  if (q.data && sh.length >= 2 && sh[0] && sh[1]) {
    const s0 = sh[0], s1 = sh[1];
    const d = hs.map((_, k) => s0[k] - s1[k]), a = d.indexOf(Math.max(...d)), b = d.indexOf(Math.min(...d));
    note = <>{ds.stores[ks[0]]}店は<b>{hn(hs[a])}</b>、{ds.stores[ks[1]]}店は<b>{hn(hs[b])}</b>の割合が相手より高い</>;
  }
  return (
    <>
      <div className="stw">{ks.map((k, i) => {
        const vs = top.map((g) => val(data.rows.find((r) => r.id === g.id)?.c.get(k)));
        // 構成の帯：店の中にマイナスの項目があれば、帯を分けず、差し引きの長さだけを出す
        const oth = negIn[i] ? 0 : Math.max(0, tot[i] - vs.reduce((a, b) => a + b, 0));
        return (
          <div key={k} className="stb">
            <span className="stn"><i style={{ background: STC[i % STC.length] }} />{ds.stores[k]}店</span>
            <span className="stv">{money(tot[i], v.unit)}</span>
            <span className={'str' + (negIn[i] ? ' neg' : '')} style={{ width: `${((Math.abs(tot[i]) / mx) * 100).toFixed(1)}%` }}>{!negIn[i] && vs.map((z, j) => (z > 0 ? <i key={j} style={{ flex: z, background: top[j].c }} /> : null))}{oth > 0 && <i style={{ flex: oth, background: OTHER }} />}</span>
          </div>
        );
      })}</div>
      <p className="cxl">時間帯の形（金額・各店の1日＝100%）</p>
      <SqlNote q={q} />
      <svg className="tsv" viewBox={`0 0 ${W} ${Ht}`} role="img" aria-label="店ごとの時間帯の形">
        {[0, 0.5, 1].map((u) => <g key={u}><line x1={L} x2={W - R} y1={y(my * u)} y2={y(my * u)} className="tg" /><text x={L - 3} y={y(my * u) + 3} textAnchor="end" className="tax">{(my * u * 100).toFixed(0)}%</text></g>)}
        {hs.map((h, k) => (k % 2 ? null : <text key={h} x={x(k)} y={Ht - 4} textAnchor="middle" className="tax">{h}</text>))}
        {hs.map((h, k) => (out(h) ? <rect key={'o' + h} x={x(k) - (W - L - R) / Math.max(1, NH - 1) / 2} y={T} width={(W - L - R) / Math.max(1, NH - 1)} height={Ht - T - B} fill="rgba(139,149,173,.08)" /> : null))}
        {q.data && sh.map((r, i) => (r ? <polyline key={i} points={r.map((u, k) => `${x(k)},${y(u)}`).join(' ')} fill="none" stroke={STC[i % STC.length]} strokeWidth={2} strokeLinejoin="round" /> : null))}
      </svg>
      <div className="cxleg">{ks.map((k, i) => <span key={k}><i style={{ background: STC[i % STC.length] }} />{ds.stores[k]}店</span>)}</div>
      {note && <p className="cxn">{note}</p>}
      {(negIn.some(Boolean) || (q.data && sh.some((r) => r == null))) && <p className="cxn">マイナス（返品など）のある店は、構成の帯{q.data && sh.some((r) => r == null) ? '・時間帯の形' : ''}を出していません（灰色の帯は差し引きの合計）。</p>}
    </>
  );
}


/** 日ごとの構成比の柱。タップした位置にいちばん近い日を選び、日付と「その日のグラフ」を出す（柱が細くても選べる） */
function DailyCols({ data, top, val, live, onOpen }: {
  data: TableData; top: { id: number; c: string }[]; val: (c: { 0: number; 1: number } | undefined) => number; live: TableData['rows']; onOpen: (k: number) => void;
}) {
  const ds = useApp((s) => s.ds)!;
  const v = useApp((s) => s.v);
  const [sel, setSel] = useState<number | null>(null);
  const ks = data.colKeys, step = ks.length > 20 ? 7 : ks.length > 10 ? 2 : 1;
  const byId = new Map(data.rows.map((r) => [r.id, r]));
  const pick = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    setSel(Math.max(0, Math.min(ks.length - 1, Math.floor(((e.clientX - r.left) / r.width) * ks.length))));
  };
  const key = (e: React.KeyboardEvent) => {
    const d = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
    if (d) { e.preventDefault(); setSel((s) => Math.max(0, Math.min(ks.length - 1, (s ?? (d > 0 ? -1 : ks.length)) + d))); }
    if (e.key === 'Enter' && sel != null) onOpen(ks[sel]);
  };
  return (
    <>
      <div className="cdc" role="slider" tabIndex={0} aria-label="日を選ぶ（左右の矢印、Enter で開く）" aria-valuemin={0} aria-valuemax={ks.length - 1} aria-valuenow={sel ?? 0}
        aria-valuetext={sel != null ? (data.colLabels?.get(ks[sel]) ?? colLabelOf(ds, v, ks[sel])) : '未選択'} onPointerUp={pick} onKeyDown={key}>
        {ks.map((k, n) => {
          const vs = top.map((g) => val(byId.get(g.id)?.c.get(k)));
          // その日にマイナスの項目があれば、その日の柱は分けない（斜線。構成比を出さない）
          const neg = !shapeOk(live.map((r) => val(r.c.get(k)))) && live.some((r) => val(r.c.get(k)) < 0);
          const all = live.reduce((a, r) => a + val(r.c.get(k)), 0), oth = Math.max(0, all - vs.reduce((a, b) => a + b, 0));
          return (
            <span key={k} className={(sel === n ? 'on' : sel != null ? 'dim' : '') + (neg ? ' neg' : '')}>
              {all && !neg ? <>{vs.map((x, i) => (x > 0 ? <i key={i} style={{ flex: x, background: top[i].c }} /> : null))}{oth > 0 && <i style={{ flex: oth, background: OTHER }} />}</> : null}
            </span>
          );
        })}
      </div>
      <div className="cdl">{ks.map((k, n) => <span key={k}>{n % step === 0 ? (data.colLabels?.get(k) ?? colLabelOf(ds, v, k)).replace(/\(.*$/, '').split('〜')[0] : ''}</span>)}</div>
      {sel != null && (
        <div className="cdsel"><b>{(data.colLabels?.get(ks[sel]) ?? colLabelOf(ds, v, ks[sel]))}</b>
          <button onClick={() => onOpen(ks[sel])}>その{dateCols(ds, v)?.g === 'w' ? '週' : dateCols(ds, v)?.g === 'm' ? '月' : '日'}のグラフ ›</button>
          <button className="ib sm" aria-label="選ぶのをやめる" onClick={() => setSel(null)}>×</button></div>
      )}
    </>
  );
}
