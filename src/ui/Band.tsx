// 構成比の場所：ふだんは構成比の帯。表の形によって、合うものに切り替える
//  ・列が日別（5日以上）→ 日ごとの構成比（100% の柱）
//  ・列が店舗（全店・2店以上）→ 店舗比較（構成の棒＋時間帯の形）
//  ・商品（20件以上）→ 構成比／ABC／値引 を切り替え
import { useMemo, useRef } from 'react';
import { useSql } from '../data/useSql';
import { useApp, LV } from '../state/store';
import { discRate, effectiveEx, type TableData } from '../lib/agg';
import { periodDates } from '../lib/period';
import { exWhere, nodeWhere } from '../lib/scope';
import { abcOf } from '../lib/abc';
import { money } from '../lib/fmt';
import { CMPC, OTHER } from './SalesTable';
import { useLongPress } from './useLongPress';
import { tapRow } from './a11y';

// 店の色（構成の色・累積のオレンジ・値引の黄色とは別にする）
const STC = ['#e8ecf5', '#9db4ff', '#f0abfc', '#86efac'];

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
  const val = (c: { 0: number; 1: number } | undefined) => (c ? Math.max(0, mm === 'q' ? c[0] : c[1]) : 0);
  const live = data.rows.filter((r) => !r.ex);

  // ふだんの帯（上位7件＋他）
  const band = useMemo(() => {
    const rows = live.map((r) => [r.id, val(r.t)] as [number, number]).filter((x) => x[1] > 0).sort((a, b) => b[1] - a[1]);
    const T = rows.reduce((a, b) => a + b[1], 0) || 1;
    const top = rows.slice(0, 7).map(([id, x]) => ({ id, x, p: x / T, c: colors.get(id) || OTHER, n: ds.levels[lvl][id][0] }));
    const rest = rows.slice(7).reduce((a, b) => a + b[1], 0);
    return rest > 0 ? [...top, { id: -1, x: rest, p: rest / T, c: OTHER, n: `他 ${rows.length - 7}件` }] : top;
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
    title = <>商品のABC・金額{v.abc ? <b className="abcon">{v.abc}だけ表示中 <button aria-label="ABCの絞り込みを外す" onClick={() => set({ abc: null })}>×</button></b> : '（範囲をタップで表を絞り込み）'}</>;
    body = <AbcView items={live.map((r) => ({ id: r.id, v: r.t[1] }))} on={v.abc} onPick={(k) => set({ abc: v.abc === k ? null : k })} />;
  } else if (isItem && cv === 'disc') {
    title = '値引率×売上金額（点をタップでその商品）';
    body = <DiscView ds={ds} rows={live} onPick={(id) => onCell(id, null)} />;
  } else if (isStore) {
    title = `店舗比較（${LV[lvl]}の構成・${mLabel}）`;
    body = <StoreView data={data} top={top} val={val} />;
  } else if (daily) {
    title = `${LV[lvl]}の構成比（日ごと・${mLabel}）　日をタップでその日のグラフ`;
    const step = data.colKeys.length > 20 ? 7 : data.colKeys.length > 10 ? 2 : 1;
    body = (
      <>
        <div className="cdc">{data.colKeys.map((k) => {
          const vs = top.map((g) => val(data.rows.find((r) => r.id === g.id)?.c.get(k)));
          const all = live.reduce((a, r) => a + val(r.c.get(k)), 0), oth = Math.max(0, all - vs.reduce((a, b) => a + b, 0));
          return (
            <button key={k} aria-label={`${ds.dates[k].label}の構成`} onClick={() => onCell(null, k)}>
              {all ? <>{vs.map((x, i) => (x > 0 ? <i key={i} style={{ flex: x, background: top[i].c }} /> : null))}{oth > 0 && <i style={{ flex: oth, background: OTHER }} />}</> : null}
            </button>
          );
        })}</div>
        <div className="cdl">{data.colKeys.map((k, n) => <span key={k}>{n % step === 0 ? ds.dates[k].label.replace(/\(.*$/, '') : ''}</span>)}</div>
      </>
    );
  } else {
    body = <div className="cmpb">{band.map((g) => <button key={g.id} data-id={g.id < 0 ? undefined : g.id} style={{ flex: g.x, background: g.c }} disabled={g.id < 0} aria-label={`${g.n} ${(g.p * 100).toFixed(0)}%`} onClick={() => tap(g.id)} />)}</div>;
  }
  const showLegend = !(isItem && cv !== 'band');

  if (band.length < 2) return <section className="cmp" ref={box} hidden />;
  return (
    <section className="cmp" ref={box}>
      {isItem && (
        <div className="cmptab" role="tablist">{([['band', '構成比'], ['abc', 'ABC'], ['disc', '値引']] as const).map(([k, l]) => (
          <button key={k} role="tab" aria-selected={cv === k} onClick={() => set({ cv: k, abc: k === 'abc' ? v.abc : null })}>{l}</button>
        ))}</div>
      )}
      <div className="cmph">{title}</div>
      {body}
      {showLegend && (
        <div className="cmpl">{band.map((g) => <button key={g.id} data-id={g.id < 0 ? undefined : g.id} disabled={g.id < 0} onClick={() => tap(g.id)}><i style={{ background: g.c }} />{g.n}<b>{(g.p * 100).toFixed(g.p < 0.01 ? 1 : 0)}%</b></button>)}</div>
      )}
    </section>
  );
}

function AbcView({ items, on, onPick }: { items: { id: number; v: number }[]; on: string | null; onPick: (k: 'A' | 'B' | 'C') => void }) {
  const { cum, nA, nB, N } = useMemo(() => abcOf(items), [items]);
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
      <p className="cxn">{N}品のうち<b>上位{nA}品（{((nA / N) * 100).toFixed(0)}%）で売上の8割</b>。A＝欠品させない、C＝棚を絞る候補。</p>
    </>
  );
}

function DiscView({ ds, rows, onPick }: { ds: { levels: [string, number, string][][] }; rows: TableData['rows']; onPick: (id: number) => void }) {
  const its = rows.map((r) => [r.id, r.t[1], discRate(r.t)] as const).filter((x): x is readonly [number, number, number] => x[1] > 0 && x[2] != null).sort((a, b) => b[1] - a[1]).slice(0, 300);
  if (its.length < 2) return <p className="cxn">値引のある商品がありません</p>;
  // 部門をたどる
  const dept = (id: number) => { let x = id; for (let l = 3; l > 0; l--) x = ds.levels[l][x][1]; return x; };
  const W = 340, L = 40, R = 6, T = 6, B = 20, Ht = 180;
  const mr = Math.max(0.1, Math.min(0.6, Math.ceil(Math.max(...its.map((x) => x[2])) * 10) / 10));
  const lo = Math.log10(Math.max(1, Math.min(...its.map((x) => x[1])))), hi = Math.log10(Math.max(...its.map((x) => x[1]))) || 1;
  const x = (r: number) => L + ((W - L - R) * Math.max(0, Math.min(r, mr))) / mr;
  const y = (a: number) => T + (Ht - T - B) * (1 - (Math.log10(Math.max(1, a)) - lo) / (hi - lo || 1));
  // 部門の色：部門の売上の順位で決める（全部門の表の帯と同じ考え方。色は部門について回る）
  const dt = new Map<number, number>();
  rows.forEach((r) => { const d = dept(r.id); dt.set(d, (dt.get(d) || 0) + Math.max(0, r.t[1])); });
  const drank = [...dt.entries()].sort((a, b) => b[1] - a[1]).map(([d]) => d);
  const dcol = (d: number) => CMPC[drank.indexOf(d)] ?? OTHER;
  const deps = drank.filter((d) => its.some(([id]) => dept(id) === d));
  // 目盛り：1・2・5 × 10 のべき
  const ticks: number[] = [];
  for (let p = Math.floor(lo); p <= Math.ceil(hi); p++) for (const m of [1, 2, 5]) { const t = m * 10 ** p; const l = Math.log10(t); if (l >= lo - 1e-9 && l <= hi + 1e-9) ticks.push(t); }
  const yl = (t: number) => (t >= 1e6 ? t / 1e6 + '百万' : t >= 1e3 ? (t / 1e3).toLocaleString() + '千' : t.toLocaleString());
  return (
    <>
      <svg className="tsv" viewBox={`0 0 ${W} ${Ht}`} role="group" aria-label="値引率と売上">
        {ticks.map((t) => <g key={t}><line x1={L} x2={W - R} y1={y(t)} y2={y(t)} className="tg" /><text x={L - 3} y={y(t) + 3} textAnchor="end" className="tax">{yl(t)}</text></g>)}
        {[0, 0.1, 0.2, 0.3, 0.4, 0.5].filter((r) => r <= mr + 1e-9).map((r) => <g key={r}><line x1={x(r)} x2={x(r)} y1={T} y2={Ht - B} className="tg" /><text x={x(r)} y={Ht - 5} textAnchor={r === 0 ? 'start' : Math.abs(r - mr) < 1e-9 ? 'end' : 'middle'} className="tax">{Math.round(r * 100)}%</text></g>)}
        {its.map(([id, a, r]) => (
          <circle key={id} cx={x(r)} cy={y(a)} r={4.5} fill={dcol(dept(id))} fillOpacity={0.85} stroke="var(--zone)" strokeWidth={1.2} className="dpt"
            aria-label={`${ds.levels[3][id][0]} 値引率${(r * 100).toFixed(1)}% ${money(a, 'k')}`} {...tapRow(() => onPick(id))} />
        ))}
      </svg>
      <div className="cxleg">{deps.map((d) => <span key={d}><i style={{ background: dcol(d) }} />{ds.levels[0][d][0]}</span>)}</div>
      <p className="cxn">右へ行くほど値引に頼って売れている。左上＝値引なしで売れる強い商品。縦は売上（対数の目盛り）。</p>
    </>
  );
}

function StoreView({ data, top, val }: { data: TableData; top: { id: number; c: string }[]; val: (c: { 0: number; 1: number } | undefined) => number }) {
  const ds = useApp((s) => s.ds)!;
  const v = useApp((s) => s.v);
  const ks = data.colKeys, live = data.rows.filter((r) => !r.ex);
  const tot = ks.map((k) => live.reduce((a, r) => a + val(r.c.get(k)), 0)), mx = Math.max(1, ...tot);
  // 店ごとの時間帯の形（各店の1日＝100%）
  const node = v.path.length ? nodeWhere([v.path.length - 1, v.path[v.path.length - 1]]) : [];
  const w = [`d IN (${periodDates(ds, v.period, v.from, v.to).join(',') || -1})`, ...node, ...exWhere(ds, effectiveEx(ds, v))];
  const q = useSql([`SELECT store, h, sum(a)::DOUBLE AS a FROM facts WHERE ${w.join(' AND ')} GROUP BY 1, 2`], ([r]) => r);
  const hs = ds.hours, NH = hs.length;
  const sh = ks.map((k) => {
    const a = hs.map((h) => Number(q.data?.find((z) => Number(z.store) === k && Number(z.h) === h)?.a || 0));
    const t = a.reduce((p, x) => p + x, 0) || 1;
    return a.map((x) => x / t);
  });
  const my = Math.max(0.01, ...sh.flat()) * 1.1;
  const W = 340, L = 30, R = 6, T = 6, B = 18, Ht = 120, x = (k: number) => L + ((W - L - R) * k) / Math.max(1, NH - 1), y = (u: number) => T + (Ht - T - B) * (1 - u / my);
  const out = (h: number) => v.h1 != null && v.h2 != null && (h < v.h1 || h > v.h2);
  let note: React.ReactNode = null;
  if (q.data && sh.length >= 2) {
    const d = hs.map((_, k) => sh[0][k] - sh[1][k]), a = d.indexOf(Math.max(...d)), b = d.indexOf(Math.min(...d));
    note = <>{ds.stores[ks[0]]}店は<b>{hs[a]}時台</b>、{ds.stores[ks[1]]}店は<b>{hs[b]}時台</b>の割合が相手より高い</>;
  }
  return (
    <>
      <div className="stw">{ks.map((k, i) => {
        const vs = top.map((g) => val(data.rows.find((r) => r.id === g.id)?.c.get(k)));
        const oth = Math.max(0, tot[i] - vs.reduce((a, b) => a + b, 0));
        return (
          <div key={k} className="stb">
            <span className="stn"><i style={{ background: STC[i % STC.length] }} />{ds.stores[k]}店</span>
            <span className="stv">{money(tot[i], v.unit)}</span>
            <span className="str" style={{ width: `${((tot[i] / mx) * 100).toFixed(1)}%` }}>{vs.map((z, j) => (z > 0 ? <i key={j} style={{ flex: z, background: top[j].c }} /> : null))}{oth > 0 && <i style={{ flex: oth, background: OTHER }} />}</span>
          </div>
        );
      })}</div>
      <p className="cxl">時間帯の形（金額・各店の1日＝100%）</p>
      <svg className="tsv" viewBox={`0 0 ${W} ${Ht}`} role="img" aria-label="店ごとの時間帯の形">
        {[0, 0.5, 1].map((u) => <g key={u}><line x1={L} x2={W - R} y1={y(my * u)} y2={y(my * u)} className="tg" /><text x={L - 3} y={y(my * u) + 3} textAnchor="end" className="tax">{(my * u * 100).toFixed(0)}%</text></g>)}
        {hs.map((h, k) => (k % 2 ? null : <text key={h} x={x(k)} y={Ht - 4} textAnchor="middle" className="tax">{h}</text>))}
        {hs.map((h, k) => (out(h) ? <rect key={'o' + h} x={x(k) - (W - L - R) / Math.max(1, NH - 1) / 2} y={T} width={(W - L - R) / Math.max(1, NH - 1)} height={Ht - T - B} fill="rgba(139,149,173,.08)" /> : null))}
        {q.data && sh.map((r, i) => <polyline key={i} points={r.map((u, k) => `${x(k)},${y(u)}`).join(' ')} fill="none" stroke={STC[i % STC.length]} strokeWidth={2} strokeLinejoin="round" />)}
      </svg>
      <div className="cxleg">{ks.map((k, i) => <span key={k}><i style={{ background: STC[i % STC.length] }} />{ds.stores[k]}店</span>)}</div>
      {note && <p className="cxn">{note}</p>}
    </>
  );
}

