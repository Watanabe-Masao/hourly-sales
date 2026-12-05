import { useEffect, useMemo, useRef, useState } from 'react';
import { useApp, LV } from '../state/store';
import { loadDataset, clearDataset } from '../data/persist';
import { loadIntoDuck } from '../data/duck';
import { periodLabel, hourLabel, periodDates } from '../lib/period';
import { hourIn, pathExcluded } from '../lib/agg';
import { ROOT, type Scope, type Node } from '../lib/scope';
import { money, fmtInt, rateTxt, metricLabel } from '../lib/fmt';
import { ImportScreen } from './ImportScreen';
import { SalesTable, OTHER, chainOf, rankColors } from './SalesTable';
import { Sheets, type SheetKind } from './Sheets';
import { Calendar, type CalTab } from './Calendar';
import { CellPanel, type PanelMemo } from './panel/CellPanel';
import { Toast, toast, changeView } from './toast';
import { Stockout, type SoState } from './Stockout';
import { NextSteps } from './NextSteps';
import { Matrix } from './Matrix';
import { Peek, type PeekActions } from './Peek';
import { useLongPress } from './useLongPress';


import { useTable } from './useTable';

/** 重なり画面（積み重ねて、閉じると元へ戻る）。離れたときの状態も持つ */
type Ov = { k: 'cell'; sc: Scope; memo?: PanelMemo } | { k: 'so'; st: SoState } | { k: 'mx'; sc: Scope };

export function App() {
  const ds = useApp((s) => s.ds);
  const setDs = useApp((s) => s.setDs);
  const [boot, setBoot] = useState(true);
  const [imp, setImp] = useState(false);

  useEffect(() => {
    loadDataset()
      .then(async (d) => { if (d) { await loadIntoDuck(d); setDs(d); } })
      .catch(() => undefined)
      .finally(() => setBoot(false));
  }, [setDs]);

  if (boot) return <div className="imp"><p className="prog">準備しています…</p></div>;
  if (!ds || imp) return <ImportScreen onClose={ds ? () => setImp(false) : undefined} />;
  return <Main onImport={() => setImp(true)} />;
}

function Main({ onImport }: { onImport: () => void }) {
  const ds = useApp((s) => s.ds)!;
  const v = useApp((s) => s.v);
  const set = useApp((s) => s.set);
  const tq = useTable();
  const data = tq.data;
  const [sheet, setSheet] = useState<SheetKind>(null);
  const [cal, setCal] = useState<CalTab | null>(null);
  // 重なり画面の積み重ね：閉じると、開いた元の画面へ戻る
  const [ovs, setOvs] = useState<Ov[]>([]);
  const push = (o: Ov) => setOvs((x) => [...x, o]);
  const pop = () => { if (ovs.length > 1) toast('ひとつ前の画面に戻りました'); setOvs((x) => x.slice(0, -1)); };
  const saveTop = (o: Ov) => setOvs((x) => x.map((p, i) => (i === x.length - 1 && p.k === o.k ? o : p)));
  const exitAll = () => setOvs([]);
  const top = ovs[ovs.length - 1];
  const pdates = useMemo(() => periodDates(ds, v.period, v.from, v.to), [ds, v.period, v.from, v.to]);
  const tableHours = useMemo(() => ds.hours.filter((h) => hourIn(v, h)), [ds, v]);
  const colors = useMemo(() => (data ? rankColors(data.rows) : new Map<number, string>()), [data]);
  const openCell = (rowId: number | null, colKey: number | null) => {
    const node: Node = rowId != null && data ? [data.level, rowId] : v.path.length ? [v.path.length - 1, v.path[v.path.length - 1]] : ROOT;
    push({ k: 'cell', sc: {
      node,
      store: colKey != null && v.axis === 'store' ? colKey : v.store,
      dates: colKey != null && v.axis === 'date' ? [colKey] : pdates,
      hours: colKey != null && v.axis === 'hour' ? [colKey] : tableHours,
    } });
  };
  const openSo = (st: SoState = { st: null, d: null, it: null }) => push({ k: 'so', st });
  // 長押しのプレビュー（重なり画面の上に一時的に出す。操作を選ぶと、その画面を積む）
  const [peek, setPeek] = useState<{ sc: Scope; label?: string } | null>(null);
  const baseScope = (node: Node): Scope => ({ node, store: v.store, dates: pdates, hours: tableHours });
  const peekRow = (key: string | null) => {
    if (key == null) { const node: Node = v.path.length ? [v.path.length - 1, v.path[v.path.length - 1]] : ROOT; setPeek({ sc: baseScope(node), label: (v.path.length ? ds.levels[node[0]][node[1]][0] : '全部門') + ' 計' }); return; }
    const [l, id] = key.split(':').map(Number);
    setPeek({ sc: baseScope([l, id]) });
  };
  const peekAct: PeekActions = {
    cell: (sc) => push({ k: 'cell', sc }),
    drill: (n) => { exitAll(); if (n[0] >= 0 && n[0] < 3) changeView(`${ds.levels[n[0]][n[1]][0]}の中へ`, () => set({ path: chainOf(ds, n[0], n[1]), flat: null })); },
    matrix: (sc) => push({ k: 'mx', sc }),
    ranking: (n) => { exitAll(); changeView('商品ランキングにしました', () => set({ path: n[0] < 0 ? [] : chainOf(ds, n[0], n[1]), flat: 3, sk: 'tot', sd: 'd', sx: false })); },
    stockout: (it, st) => openSo({ st, d: null, it }),
  };
  const [menu, setMenu] = useState(false);
  const [chk, setChk] = useState(false);
  const wrapRef = useRef<HTMLElement>(null);
  const cmpRef = useRef<HTMLElement>(null);
  // 構成比の帯・チップも長押しでプレビュー
  const cmpLp = useLongPress(cmpRef, 'button[data-id]', (b) => { if (data) peekRow(`${data.level}:${b.dataset.id}`); });
  const bandTap = (id: number) => { if (cmpLp.fired() || !data) return; if (data.level < 3) set({ path: chainOf(ds, data.level, id), flat: null }); else openCell(id, null); };

  const crumb = [{ i: 0, n: '全部門' }, ...v.path.map((id, l) => ({ i: l + 1, n: ds.levels[l][id][0] }))];
  const tot = data?.tot;
  const band = useMemo(() => {
    if (!data) return [];
    const rows = data.rows.filter((r) => !r.ex).map((r) => [r.id, Math.max(0, r.t[1])] as [number, number]).filter((x) => x[1] > 0).sort((a, b) => b[1] - a[1]);
    const T = rows.reduce((a, b) => a + b[1], 0) || 1;
    const top = rows.slice(0, 7).map(([id, x]) => ({ id, x, p: x / T, c: colors.get(id) || OTHER, n: ds.levels[data.level][id][0] }));
    const rest = rows.slice(7).reduce((a, b) => a + b[1], 0);
    return rest > 0 ? [...top, { id: -1, x: rest, p: rest / T, c: OTHER, n: `他 ${rows.length - 7}件` }] : top;
  }, [data, ds, colors]);

  return (
    <div className="app">
      <header className="top">
        <div className="t1"><h1>店別 時間帯売上</h1><p>{v.store < 0 ? '全店' : ds.stores[v.store] + '店'}・{periodLabel(ds, v.period, v.from, v.to)}・{hourLabel(v.h1, v.h2)}{v.ex.length ? `・${v.ex.length}件除外` : ''}</p></div>
        {tot && <div className="kpi"><span>金額 <b>{money(tot[1], v.unit)}</b></span><span>数量 <b>{fmtInt(tot[0])}</b></span><span>単価 <b>{tot[0] ? fmtInt(tot[1] / tot[0]) + '円' : '—'}</b></span><span>値引 <b>{money(-tot[2], v.unit)}（{rateTxt(tot)}）</b></span></div>}
      </header>
      <nav className="nav">
        <button className="ib" aria-label="一つ上の階層へ" disabled={!v.path.length && v.flat == null} onClick={() => set((s) => (s.flat != null ? { flat: null } : { path: s.path.slice(0, -1) }))}>‹</button>
        <div className="crumb">{crumb.map((c, j) => (
          <span key={c.i}>{j > 0 && <i>›</i>}<button aria-current={j === crumb.length - 1 || undefined} onClick={() => set({ path: v.path.slice(0, c.i), flat: null })}>{c.n}</button></span>
        ))}</div>
        <button className="lvb" onClick={() => set({ flat: v.flat == null && v.path.length < 3 ? 3 : null })}>{v.flat != null ? '階層表示' : '商品一覧'}</button>
        <button className="ib ckb" aria-label="集計から外す行を選ぶ" aria-pressed={chk} onClick={() => { setChk(!chk); if (!chk) toast('外す行のチェックを外してください（名前を右へスワイプでも開けます）'); }}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="3" /><path d="M8 12l3 3 5-6" /></svg>
        </button>
        <button className="ib" aria-label="データ" onClick={() => setMenu((x) => !x)}>⋯</button>
      </nav>
      {menu && (
        <div className="menu">
          <p className="mut">データ：{ds.dates[0]?.label}〜{ds.dates[ds.dates.length - 1]?.label}・{ds.stores.length}店・{ds.files.length}ファイル（{new Date(ds.importedAt).toLocaleString('ja-JP')} 読み込み）</p>
          <button onClick={() => { setMenu(false); onImport(); }}>別のデータを読み込む</button>
          <button className="danger" onClick={async () => { if (confirm('この端末に保存したデータを消しますか？')) { await clearDataset(); location.reload(); } }}>保存したデータを消す</button>
        </div>
      )}
      <section className="cmp" ref={cmpRef} hidden={!data || band.length < 2}>
        {data && band.length > 1 && (<>
          <div className="cmph">{LV[data.level]}の構成比（金額）</div>
          <div className="cmpb">{band.map((g) => <button key={g.id} data-id={g.id < 0 ? undefined : g.id} style={{ flex: g.x, background: g.c }} disabled={g.id < 0} aria-label={`${g.n} ${(g.p * 100).toFixed(0)}%`}
            onClick={() => bandTap(g.id)} />)}</div>
          <div className="cmpl">{band.map((g) => <button key={g.id} data-id={g.id < 0 ? undefined : g.id} disabled={g.id < 0} onClick={() => bandTap(g.id)}><i style={{ background: g.c }} />{g.n}<b>{(g.p * 100).toFixed(g.p < 0.01 ? 1 : 0)}%</b></button>)}</div>
        </>)}
      </section>
      {data && pathExcluded(ds, v) && (
        <p className="exn">「{ds.levels[v.path.length - 1][v.path[v.path.length - 1]][0]}」は集計から外しています。中身はそのまま表示しています。</p>
      )}
      {v.ex.length > 0 && (
        <div className="exb">
          <span>除外中：<b>{v.ex.slice(0, 3).map((k) => { const [l, id] = k.split(':').map(Number); return ds.levels[l]?.[id]?.[0] ?? '?'; }).join('、')}</b>{v.ex.length > 3 ? ` ほか${v.ex.length - 3}件` : ''}</span>
          <button className={'exhb' + (v.hideEx ? ' on' : '')} aria-pressed={v.hideEx} onClick={() => { set({ hideEx: !v.hideEx }); toast(v.hideEx ? '除外した行を表示しました' : '除外した行を隠しました'); }}>{v.hideEx ? '除外を表示' : '除外を隠す'}</button>
          <button onClick={() => changeView('すべて集計に戻しました', () => set({ ex: [] }))}>すべて戻す</button>
        </div>
      )}
      <main className="wrap" ref={wrapRef}>{tq.error && <p className="err pad">集計できませんでした：{tq.error}</p>}{data ? <><SalesTable data={data} color={colors} onCell={openCell} onPeek={peekRow} chk={chk} setChk={setChk} wrapRef={wrapRef} /><NextSteps data={data} onCell={openCell} onStockout={() => openSo()} /></> : <p className="mut pad">集計中…</p>}</main>
      <nav className="bnav">
        <button onClick={() => setSheet('store')}><span>店舗</span><b>{v.store < 0 ? '全店' : ds.stores[v.store] + '店'}</b></button>
        <button onClick={() => setCal('d')}><span>期間</span><b>{periodLabel(ds, v.period, v.from, v.to)}</b></button>
        <button onClick={() => setCal('h')}><span>時間帯</span><b>{hourLabel(v.h1, v.h2)}</b></button>
        <button onClick={() => setSheet('axis')}><span>列</span><b>{{ date: '日別', hour: '時間帯', store: '店舗' }[v.axis]}</b></button>
        <button onClick={() => setSheet('show')}><span>表示</span><b>{metricLabel[v.metric]}</b></button>
      </nav>
      <Sheets kind={sheet} onClose={() => setSheet(null)} />
      {cal && <Calendar tab={cal} onClose={() => setCal(null)} />}
      {top?.k === 'cell' && data && (
        <CellPanel key={ovs.length} init={top.sc} pdates={pdates} tableHours={tableHours} tableColors={colors} tableLevel={data.level}
          onClose={pop} onExit={exitAll} onStockout={(it, st, d) => openSo({ st, d, it })} onMatrix={(sc) => push({ k: 'mx', sc })}
          memo={top.memo} onMemo={(m) => saveTop({ k: 'cell', sc: top.sc, memo: m })} />
      )}
      {top?.k === 'so' && (
        <Stockout key={ovs.length} init={top.st} onClose={pop}
          onChange={(st) => saveTop({ k: 'so', st })}
          onOpenCell={(sc) => push({ k: 'cell', sc })} />
      )}
      {top?.k === 'mx' && (
        <Matrix key={ovs.length} sc={top.sc} onClose={pop} onCell={(sc) => push({ k: 'cell', sc })} onPeek={(sc) => setPeek({ sc })} />
      )}
      {peek && <Peek key={peek.sc.node.join(':') + peek.sc.dates.join(',') + peek.sc.hours.join(',')} sc={peek.sc} label={peek.label} pdates={pdates} onClose={() => setPeek(null)} act={peekAct} />}
      <Toast />
    </div>
  );
}
