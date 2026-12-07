import { lazy, useEffect, useMemo, useRef, useState } from 'react';
import { resetView, useApp, LV, type View } from '../state/store';
import { loadDataset, clearDataset } from '../data/persist';
import { showData } from '../data/show';
import { periodLabel, hourLabel, viewDays, trendBlocks } from '../lib/period';
import { hourIn, pathExcluded } from '../lib/agg';
import { ROOT, type Scope, type Node } from '../lib/scope';
import { money, fmtInt, rateTxt, DISC_DEF } from '../lib/fmt';
import { exKey, exNode } from '../lib/sql';
import { ImportScreen } from './ImportScreen';
import { SalesTable, chainOf, rankColors } from './SalesTable';
import { Sheets, type SheetKind } from './Sheets';
import { Calendar, type CalTab } from './Calendar';
import type { PanelMemo } from './panel/CellPanel';
// グラフ（ECharts）は開いたときに読み込む（最初の表示を軽くする）
const CellPanel = lazy(() => import('./panel/CellPanel').then((m) => ({ default: m.CellPanel })));
const Trend = lazy(() => import('./panel/Trend').then((m) => ({ default: m.Trend })));
import { Toast, toast, changeView } from './toast';
import { Stockout, type SoState } from './Stockout';
import { StockoutB } from './StockoutB';
import { NextSteps } from './NextSteps';
import { Matrix } from './Matrix';
import { Peek, type PeekActions } from './Peek';
import { Band } from './Band';
import { Search } from './Search';
import { CondSheet } from './CondSheet';
import { Steps } from './Steps';
import { ScopePick } from './ScopePick';
import { SideCtx, PageCtx, PageNavCtx } from './Shell';
import { useVariant } from './variant';
import { useBack } from './useBack';
import { TableSettings } from './TableSettings';
import { MergeBar } from './MergeBar';
import { Groups } from './Groups';
import { BACK } from '../lib/back';
import { useTheme, type Theme } from './theme';
import { TargetCtx, scopeView, viewScope, type Target } from './target';
import { NOSEL, selCount } from '../lib/cond';
import { LoadGuard } from './LoadGuard';
import { abcActive } from '../lib/abc';
import { Hint, useHintOnce, resetHints } from './hint';


import { useTable, useCompare } from './useTable';
import { Delta } from './Delta';
import { CMP_LABEL } from '../lib/compare';

/** B：下の切り替え（見方） */
type TabKey = 'table' | 'graph' | 'mx' | 'so';
const TABS: [TabKey, string, string][] = [
  ['table', '表', 'M4 5h16v14H4zM4 10h16M4 14.5h16M10 5v14'],
  ['graph', 'グラフ', 'M5 19V11M10 19V5M15 19v-6M20 19V9'],
  ['mx', '日×時間', 'M4 4h16v16H4zM4 9.3h16M4 14.6h16M9.3 4v16M14.6 4v16'],
  ['so', '売り切れ', 'M12 4l9 16H3zM12 10v4M12 17v.5'],
];

/** 重なり画面（積み重ねて、閉じると元へ戻る）。離れたときの状態も持つ */
/** root：下の切り替え（B）から開いた画面。表の階層に合わせて出し直す */
type Ov = { k: 'cell'; sc: Scope; memo?: PanelMemo; root?: boolean } | { k: 'so'; st: SoState } | { k: 'mx'; sc: Scope; mode?: 'day' | 'wd'; root?: boolean } | { k: 'trend' };

export function App() {
  const ds = useApp((s) => s.ds);
  const [boot, setBoot] = useState(true);
  const [imp, setImp] = useState(false);
  const [bootErr, setBootErr] = useState<string | null>(null);

  useEffect(() => {
    loadDataset()
      .then(async (d) => { if (d) await showData(d); })
      // 起動時の失敗は「データなし」と見分けて伝える（読み込み直して上書きしてしまわないように）
      .catch((e: unknown) => setBootErr(e instanceof Error ? e.message : String(e)))
      .finally(() => setBoot(false));
  }, []);

  if (boot) return <div className="imp"><p className="prog">準備しています…</p></div>;
  if (bootErr && !ds) return (
    <div className="imp" role="alert">
      <h1>保存したデータを開けませんでした</h1>
      <p className="err">{bootErr}</p>
      <p className="note">データは消えていないかもしれません。まず開き直してください。それでも開けないときだけ、もう一度ファイルを読み込んでください。</p>
      <button className="big" onClick={() => location.reload()}>開き直す</button>
      <button className="link" onClick={() => setBootErr(null)}>ファイルを読み込む</button>
    </div>
  );
  if (!ds || imp) return <ImportScreen onClose={ds ? () => setImp(false) : undefined} />;
  return <Main onImport={() => setImp(true)} />;
}

function Main({ onImport }: { onImport: () => void }) {
  const ds = useApp((s) => s.ds)!;
  const v = useApp((s) => s.v);
  const set = useApp((s) => s.set);
  const tq = useTable();
  const bq = useCompare();
  const base = bq.data;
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
  const pageOpen = top?.k === 'cell' || top?.k === 'so' || top?.k === 'mx' || top?.k === 'trend';
  // グラフと内訳・日×時間帯を開いている間、指定（≡）はその画面の今の範囲を出し、変えるとその画面に反映する
  // （店・日付・時間帯・条件の開いている項目）。列・表示・比較などは表のまま
  const pageSc = top?.k === 'cell' ? top.memo?.sc ?? top.sc : top?.k === 'mx' ? top.sc : null;
  const target: Target | null = pageSc ? {
    v: scopeView(ds, v, pageSc),
    what: 'page',
    set: (p) => {
      const nv = { ...scopeView(ds, v, pageSc), ...p };
      const sc = viewScope(ds, nv);
      const rest: Partial<View> = {};
      for (const k of ['axis', 'metric', 'sub', 'unit', 'cmp', 'flat'] as const) if (k in p) (rest as Record<string, unknown>)[k] = p[k];
      if (Object.keys(rest).length) set(rest);
      setGen((g) => g + 1);
      setOvs((x) => x.map((o, i) => (i !== x.length - 1 ? o : o.k === 'cell' ? { k: 'cell', sc, root: o.root } : o.k === 'mx' ? { ...o, sc } : o)));
    },
  } : null;
  // 開いている画面は、店・期間・時間帯の指定に合わせ直す（≡ の指定で期間を替えたら、今見ている項目のまま新しい期間で出し直す）
  const vk = `${v.store}|${v.period}|${v.from}|${v.to}|${v.h1}|${v.h2}`;
  const vk0 = useRef(vk);
  const [gen, setGen] = useState(0); // 合わせ直したら、開いている画面を新しい範囲で作り直す
  useEffect(() => {
    if (vk0.current === vk) return;
    vk0.current = vk;
    setGen((g) => g + 1);
    setOvs((x) => x.map((o) => (o.k === 'cell' ? { k: 'cell', sc: baseScope((o.memo?.sc ?? o.sc).node), root: o.root } : o.k === 'mx' ? { ...o, sc: baseScope(o.sc.node) } : o)));
  }, [vk]); // eslint-disable-line react-hooks/exhaustive-deps
  useHintOnce('tb', !!data);
  const pdates = useMemo(() => viewDays(ds, v), [ds, v.period, v.from, v.to, v.cmp]); // eslint-disable-line react-hooks/exhaustive-deps
  const tableHours = useMemo(() => ds.hours.filter((h) => hourIn(v, h)), [ds, v]);
  const colors = useMemo(() => (data ? rankColors(data.rows, data.level, ds) : new Map<number, string>()), [data, ds]);
  const openCell = (rowId: number | null, colKey: number | null) => {
    const node: Node = rowId != null && data ? [data.level, rowId] : v.path.length ? [v.path.length - 1, v.path[v.path.length - 1]] : ROOT;
    push({ k: 'cell', sc: {
      node,
      store: colKey != null && v.axis === 'store' ? colKey : v.store,
      dates: colKey != null && v.axis === 'date' ? [colKey] : colKey != null && v.axis === 'trend' ? trendBlocks(ds, v).find((b) => b.k === colKey)?.dates ?? pdates : pdates,
      hours: colKey != null && v.axis === 'hour' ? [colKey] : tableHours,
    } });
  };
  const openSo = (st: SoState = { st: null, d: null, it: null }) => push({ k: 'so', st });
  // 長押しのプレビュー（重なり画面の上に一時的に出す。操作を選ぶと、その画面を積む）
  const [peek, setPeek] = useState<{ sc: Scope; label?: string } | null>(null);
  const baseScope = (node: Node): Scope => ({ node, store: v.store, dates: pdates, hours: tableHours });
  const peekRow = (key: string | null) => {
    if (key == null) { const node: Node = v.path.length ? [v.path.length - 1, v.path[v.path.length - 1]] : ROOT; setPeek({ sc: baseScope(node), label: (v.path.length ? ds.levels[node[0]][node[1]][0] : '全部門') + ' 計' }); return; }
    const [l, id] = exNode(key);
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
  const theme = useTheme();
  const [srch, setSrch] = useState(false);
  const [cond, setCond] = useState(false);
  const [scope, setScope] = useState(false);
  // 指定の一覧（①〜⑥）。各段の選択を閉じると、一覧が開いたままなのでそこに戻る
  const [steps, setSteps] = useState(false);
  const [stepsAnim, setStepsAnim] = useState(false);
  const [chk, setChk0] = useState(false);
  // 同じ単品をまとめる：表でのチェックの表示・選んだ商品（選んだ順）・まとめた単品と候補の一覧
  const [mg, setMg0] = useState(false);
  const [picked, setPicked] = useState<number[]>([]);
  const [grp, setGrp] = useState(false);
  // 外すチェックと、まとめるチェックは、どちらか片方だけ
  const setChk = (on: boolean) => { setChk0(on); if (on) setMg0(false); };
  const setMg = (on: boolean) => { setMg0(on); setPicked([]); if (on) setChk0(false); };
  const pickedSet = useMemo(() => new Set(picked), [picked]);
  // データが入れ替わると商品の番号が変わるので、選んだものは空にする
  useEffect(() => { setPicked([]); }, [ds]);
  // データが入れ替わったら（同じ単品をまとめた・解いた）、開いているグラフなどは閉じて表に戻す（商品の番号が変わるため）
  const dsRef = useRef(ds);
  useEffect(() => { if (dsRef.current === ds) return; dsRef.current = ds; setOvs([]); setPeek(null); }, [ds]);
  // B：表の設定（下から出る低いシート）
  const [tset, setTset] = useState(false);
  const wrapRef = useRef<HTMLElement>(null);
  // 配置の A/B（B＝試し中の新しい配置：上の帯を小さく、下で見方を切り替える）
  const ab = useVariant((s) => s.ab), setAb = useVariant((s) => s.set);
  const isB = ab === 'b';
  // 見出しの 店・日付・時間帯 から直接開いた選択。見出しは表の指定なので、グラフなどを開いていても表を替える
  // （開いている画面は、表の店・期間・時間帯に合わせ直る）。≡ から開いた選択は、開いている画面の範囲を替える
  const [fromHead, setFromHead] = useState(false);
  const openHead = (k: 'store' | 'date' | 'hour') => {
    const same = fromHead && (k === 'store' ? sheet === 'store' : cal === (k === 'date' ? 'd' : 'h'));
    setSteps(false); setCond(false); setSheet(null); setCal(null); setMenu(false); setTset(false);
    if (same) return; // 開いているものをもう一度押したら閉じる
    setFromHead(true);
    if (k === 'store') setSheet('store'); else setCal(k === 'date' ? 'd' : 'h');
  };
  const upLevel = () => set((s) => (s.flat != null ? { flat: null } : { path: s.path.slice(0, -1) }));
  // 端末の「戻る」で、手前に出ているものから1つずつ戻す（閉じる → ひとつ前の画面 → 上の階層）
  useBack(menu, () => setMenu(false), BACK.menu);
  useBack(!!peek, () => setPeek(null), BACK.peek);
  useBack(srch, () => setSrch(false), BACK.search);
  useBack(scope, () => setScope(false), BACK.scope);
  useBack(!!cal, () => setCal(null), BACK.cal);
  useBack(cond, () => setCond(false), BACK.cond);
  useBack(!!sheet, () => setSheet(null), BACK.sheet);
  useBack(steps, () => setSteps(false), BACK.steps);
  useBack(tset, () => setTset(false), BACK.steps);
  useBack(chk, () => setChk(false), BACK.check);
  useBack(mg, () => setMg(false), BACK.check);
  useBack(grp, () => setGrp(false), BACK.cond);
  // B：下の切り替えで開いた見方は、表と同じ階層を見ている。戻るは「上の階層へ」が先で、いちばん上まで来たら表へ戻る
  const tabRoot = isB && ovs.length === 1 && (ovs[0].k === 'so' || ((ovs[0].k === 'cell' || ovs[0].k === 'mx') && !!ovs[0].root));
  useBack(ovs.length, pop, tabRoot ? BACK.tab : BACK.page);
  useBack(v.path.length + (v.flat != null ? 1 : 0), upLevel, BACK.table);
  // B：下の切り替え（見方）。表の今の階層・店・期間・時間帯のまま、見方だけを替える。もう一度押すと、その見方の最初に戻る
  const curNode: Node = v.path.length ? [v.path.length - 1, v.path[v.path.length - 1]] : ROOT;
  const tab: TabKey | null = !ovs.length ? 'table' : ovs[0].k === 'cell' ? 'graph' : ovs[0].k === 'mx' ? 'mx' : ovs[0].k === 'so' ? 'so' : null;
  const goTab = (k: TabKey) => {
    setSteps(false); setSheet(null); setCal(null); setCond(false); setMenu(false); setChk(false); setTset(false);
    setGen((g) => g + 1);
    setOvs(k === 'table' ? [] : k === 'graph' ? [{ k: 'cell', sc: baseScope(curNode), root: true }] : k === 'mx' ? [{ k: 'mx', sc: baseScope(curNode), root: true }] : [{ k: 'so', st: { st: null, d: null, it: null } }]);
    window.scrollTo(0, 0);
  };
  // 下の切り替えから開いた画面は、表の階層が変わったら（構成のグラフから中へ入ったときなど）その階層で出し直す
  const pk = v.path.join();
  const pk0 = useRef(pk);
  useEffect(() => {
    if (pk0.current === pk) return;
    pk0.current = pk;
    setGen((g) => g + 1);
    setOvs((x) => x.map((o) => (o.k === 'cell' && o.root ? { k: 'cell', sc: baseScope(curNode), root: true } : o.k === 'mx' && o.root ? { ...o, sc: baseScope(curNode) } : o)));
  }, [pk]); // eslint-disable-line react-hooks/exhaustive-deps
  const bandTap = (id: number) => { if (!data) return; if (data.level < 3) set({ path: chainOf(ds, data.level, id), flat: null }); else openCell(id, null); };

  // 見出しの文字（今の表の範囲）
  const storeTxt = v.store < 0 ? '全店' : ds.stores[v.store] + '店', periodTxt = periodLabel(ds, v.period, v.from, v.to), hourTxt = hourLabel(v.h1, v.h2);
  const restTxt = `${v.ex.length ? `・${v.ex.length}件除外` : ''}${selCount(v.sel) ? '・絞り込み' : ''}${data && abcActive(v, data.level) ? `・ABCの${v.abc}` : ''}${v.cmp !== 'off' ? `・${v.cmp === 'prev' ? '前の期間' : v.cmp === 'day' ? '前日' : '前週'}比` : ''}`;
  const crumb = [{ i: 0, n: '全部門' }, ...v.path.map((id, l) => ({ i: l + 1, n: ds.levels[l][id][0] }))];
  const tot = data?.tot;
  // 上の並びの部品（A・B で置き場所だけが違う）
  const chips = (
    <>
      <button aria-label={`店舗を替える（いま：${storeTxt}）`} aria-expanded={fromHead && sheet === 'store'} onClick={() => openHead('store')}>{storeTxt}<i aria-hidden="true">▾</i></button>
      <button aria-label={`日付を替える（いま：${periodTxt}）`} aria-expanded={fromHead && cal === 'd'} onClick={() => openHead('date')}>{periodTxt}<i aria-hidden="true">▾</i></button>
      <button aria-label={`時間帯を替える（いま：${hourTxt}）`} aria-expanded={fromHead && cal === 'h'} onClick={() => openHead('hour')}>{hourTxt}<i aria-hidden="true">▾</i></button>
    </>
  );
  const crumbs = crumb.map((c, j) => (
    <span key={c.i}>{j > 0 && <i>›</i>}<button aria-current={j === crumb.length - 1 || undefined} onClick={() => set({ path: v.path.slice(0, c.i), flat: null })}>{c.n}</button></span>
  ));
  const searchBtn = (
    <button className="ib srb" aria-label="商品などを探す" onClick={() => setSrch(true)}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5" /><path d="M16 16l4.5 4.5" /></svg>
    </button>
  );
  const startCheck = () => { setChk(!chk); if (!chk) toast('外す行のチェックを外してください（名前を右へスワイプでも開けます）'); };
  const checkBtn = (
    <button className="ib ckb" aria-label="集計から外す行を選ぶ" aria-pressed={chk} onClick={startCheck}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="3" /><path d="M8 12l3 3 5-6" /></svg>
    </button>
  );
  const stepsBtn = (
    <button className="ib stpo" aria-label="指定（①店舗 ②日付 ③時間帯 ④列 ⑤条件 ⑥表示）を開く" aria-expanded={steps} onClick={() => {
      // もう開いていれば閉じる（引き出しと、そこから開いた選択をまとめて）
      if (steps || sheet || cal || cond) { setSteps(false); setSheet(null); setCal(null); setCond(false); return; }
      setFromHead(false); setStepsAnim(true); setSteps(true);
    }}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" /></svg>
    </button>
  );

  return (
    <div className={'app' + (isB ? ' nb' : '')}>
      {isB ? (
        // B：上の帯は2段だけ。1段目＝範囲（店・日付・時間帯）と ⋯・≡、2段目＝階層と探す（グラフなどを開いている間は出さない）
        <header className="top2">
          <div className="tr1">
            <p className="hc hc2">{chips}</p>
            <button className="ib" aria-label="データと設定" aria-expanded={menu} onClick={() => { setTset(false); setMenu((x) => !x); }}>⋯</button>
            <button className="ib stpo" aria-label={pageOpen ? '表示の設定を開く' : '表の設定（列・行・数字・対比）を開く'} aria-expanded={tset} onClick={() => { setMenu(false); setSheet(null); setCal(null); setCond(false); setTset((x) => !x); }}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h8m5 0h3M4 12h3m5 0h8M4 18h10m5 0h1" /><circle cx="14.5" cy="6" r="2" /><circle cx="9.5" cy="12" r="2" /><circle cx="16.5" cy="18" r="2" /></svg>
            </button>
          </div>
          {!pageOpen && (
            <div className="tr2">
              <div className="crumb">{crumbs}</div>
              {searchBtn}
            </div>
          )}
        </header>
      ) : (
        <>
          <header className="top">
            <div className="t1 hcw"><h1>店別 時間帯売上</h1>
              {/* 店・日付・時間帯は押してその場で替える（≡ を開かなくてよい） */}
              <p className="hc">{chips}{restTxt && <span>{restTxt.slice(1)}</span>}</p>
            </div>
            {tot && <div className="kpi" tabIndex={0} role="group" aria-label="今の表の合計">
              <span>金額 <b>{money(tot[1], v.unit)}</b>{!bq.off && <Delta cur={base ? base.ctot[1] : null} base={base?.tot[1]} />}</span>
              <span>数量 <b>{fmtInt(tot[0])}</b>{!bq.off && <Delta cur={base ? base.ctot[0] : null} base={base?.tot[0]} />}</span>
              <span>単価 <b>{tot[0] ? fmtInt(tot[1] / tot[0]) + '円' : '—'}</b>{!bq.off && <Delta cur={base && base.ctot[0] ? base.ctot[1] / base.ctot[0] : null} base={base && base.tot[0] ? base.tot[1] / base.tot[0] : null} />}</span>
              <span title={DISC_DEF}>値引 <b>{money(-tot[2], v.unit)}（{rateTxt(tot)}）</b>{!bq.off && <Delta cur={base ? -base.ctot[2] : null} base={base ? -base.tot[2] : null} />}</span>
            </div>}
          </header>
          <nav className={'nav' + (pageOpen ? ' pgm' : '')}>
            <button className="ib" aria-label="一つ上の階層へ" disabled={!v.path.length && v.flat == null} onClick={upLevel}>‹</button>
            <div className="crumb">{crumbs}</div>
            {searchBtn}
            {checkBtn}
            <button className="ib" aria-label="データ" onClick={() => setMenu((x) => !x)}>⋯</button>
            {stepsBtn}
          </nav>
        </>
      )}
      {menu && (
        <div className="menu">
          <p className="mut">データ：{ds.dates[0]?.label}〜{ds.dates[ds.dates.length - 1]?.label}・{ds.stores.length}店・{ds.files.length}ファイル（{new Date(ds.importedAt).toLocaleString('ja-JP')} 読み込み）</p>
          <div className="menuth" role="group" aria-label="画面の明るさ"><span className="mut">画面の明るさ</span>
            {([['auto', '自動'], ['dark', '暗い'], ['light', '明るい']] as [Theme, string][]).map(([k, l]) => <button key={k} aria-pressed={theme.t === k} onClick={() => theme.set(k)}>{l}</button>)}</div>
          <div className="menuth" role="group" aria-label="配置（試し中）"><span className="mut">配置（試し中）：新しい配置では、上の帯を小さくして、下で 表・グラフ・日×時間帯・売り切れ を切り替えます</span>
            {([['a', '今までどおり'], ['b', '新しい配置を試す']] as const).map(([k, l]) => <button key={k} aria-pressed={ab === k} onClick={() => { if (ab === k) return; setAb(k); setMenu(false); toast(k === 'b' ? '新しい配置にしました（「⋯」でいつでも戻せます）' : '今までどおりの配置に戻しました'); }}>{l}</button>)}</div>
          <button onClick={() => { setMenu(false); setGrp(true); }}>同じ単品をまとめる（まとめた単品・候補）{ds.groups?.length ? `：${ds.groups.length}件` : ''}</button>
          <button onClick={() => { setMenu(false); onImport(); }}>別のデータを読み込む</button>
          <button onClick={() => { setMenu(false); resetHints(); toast('操作のヒントを、また最初から出します'); }}>操作のヒントをもう一度見る</button>
          <button className="danger" onClick={async () => { if (confirm('この端末に保存した売上データと、表の条件・同じ単品のまとめなどの設定をすべて消しますか？')) { await clearDataset(); resetView(); location.reload(); } }}>保存したデータを消す</button>
        </div>
      )}
      {/* グラフと内訳などを開いている間は、表の部分を隠して（消さずに）その場所に出す。戻ると表は離れたときのまま */}
      <div className="tbarea" hidden={pageOpen}>
      {data && !isB && <Band data={data} colors={colors} onTap={bandTap} onPeek={(id) => peekRow(exKey(data.level, id))} onCell={openCell} />}
      {data && pathExcluded(ds, v) && (
        <p className="exn">「{ds.levels[v.path.length - 1][v.path[v.path.length - 1]][0]}」は集計から外しています。中身はそのまま表示しています。</p>
      )}
      {v.cmp !== 'off' && (
        <div className="exb cmpbar">
          <span>{bq.loading && !base ? '比べる期間を集計中…' : bq.error ? `比べる期間を集計できませんでした：${bq.error}` : base
            ? <>比べる期間：<b>{base.from}〜{base.to}</b>（{CMP_LABEL[v.cmp]}{!base.full ? `・同じ店で両方の日がそろった分だけで比べる（${base.n < base.want ? `${base.want}日のうち${base.n}日` : '一部の店の日を除く'}）` : ''}）　金額の差 <b>{base.ctot[1] - base.tot[1] >= 0 ? '＋' : '−'}{money(Math.abs(base.ctot[1] - base.tot[1]), v.unit)}</b>。「差」の見出しで落ちた順・伸びた順</>
            : <>比べる日がデータにありません（{CMP_LABEL[v.cmp]}）</>}</span>
          <button onClick={() => changeView('比較をやめました', () => set({ cmp: 'off' }))}>比較をやめる</button>
        </div>
      )}
      {selCount(v.sel) > 0 && (
        <div className="exb selb">
          <span>絞り込み中：{v.sel.map((ids, l) => ids.length ? <b key={l}>{LV[l]} {ids.length === 1 ? ds.levels[l][ids[0]][0] : `${ds.levels[l][ids[0]][0]} ほか${ids.length - 1}件`}　</b> : null)}</span>
          <button onClick={() => setCond(true)}>変える</button>
          <button onClick={() => changeView('絞り込みを外しました', () => set({ sel: NOSEL }))}>外す</button>
        </div>
      )}
      {data && abcActive(v, data.level) && (
        <div className="exb abcb">
          <span>絞り込み中：<b>ABCの{v.abc}だけ</b>（表の行。合計・帯はすべての商品）</span>
          <button onClick={() => changeView('ABCの絞り込みを外しました', () => set({ abc: null }))}>外す</button>
        </div>
      )}
      {v.ex.length > 0 && (
        <div className="exb">
          <span>除外中：<b>{v.ex.slice(0, 3).map((k) => { const [l, id] = exNode(k); return ds.levels[l]?.[id]?.[0] ?? '?'; }).join('、')}</b>{v.ex.length > 3 ? ` ほか${v.ex.length - 3}件` : ''}</span>
          <button className={'exhb' + (v.hideEx ? ' on' : '')} aria-pressed={v.hideEx} onClick={() => { set({ hideEx: !v.hideEx }); toast(v.hideEx ? '除外した行を表示しました' : '除外した行を隠しました'); }}>{v.hideEx ? '除外を表示' : '除外を隠す'}</button>
          <button onClick={() => changeView('すべて集計に戻しました', () => set({ ex: [] }))}>すべて戻す</button>
        </div>
      )}
      <main className="wrap" ref={wrapRef}>{tq.error && <p className="err pad">集計できませんでした：{tq.error}</p>}{data ? <><SalesTable onScope={() => setScope(true)} data={data} base={bq.off || v.metric === 'l' ? undefined : base} color={colors} onCell={openCell} onPeek={peekRow} chk={chk} setChk={setChk} mg={mg} setMg={setMg} picked={pickedSet} onPick={(id) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]))} wrapRef={wrapRef} />{!isB && <NextSteps data={data} onCell={openCell} onStockout={() => openSo()} onWeekday={() => push({ k: 'mx', sc: baseScope(v.path.length ? [v.path.length - 1, v.path[v.path.length - 1]] : ROOT), mode: 'wd' })} />}</> : <p className="mut pad">集計中…</p>}</main>
      {mg && !pageOpen && <MergeBar ids={picked} onDone={() => setPicked([])} onClose={() => setMg(false)} onList={() => setGrp(true)} />}
      </div>
      <TargetCtx.Provider value={fromHead && (sheet || cal) ? null : target}>
      <SideCtx.Provider value={{ side: true, anim: stepsAnim }}>
        {steps && !sheet && !cal && !cond && <Steps onClose={() => setSteps(false)} onOpen={(k) => {
          setStepsAnim(false); setFromHead(false);
          if (k === 'trend') { setSteps(false); if (top?.k !== 'trend') push({ k: 'trend' }); return; }
        if (k === 'store' || k === 'axis' || k === 'show' || k === 'cmp') setSheet(k);
          else if (k === 'date') setCal('d');
          else if (k === 'hour') setCal('h');
          else setCond(true);
        }} />}
      </SideCtx.Provider>
      <SideCtx.Provider value={{ side: true }}>
        <Sheets kind={sheet} onClose={() => setSheet(null)} />
        {cond && <CondSheet onClose={() => setCond(false)} />}
        {grp && <Groups onClose={() => setGrp(false)} />}
        {scope && <ScopePick onClose={() => setScope(false)} />}
      {srch && <Search onClose={() => setSrch(false)} onPick={(n) => { setSrch(false); setPeek({ sc: baseScope(n) }); }} />}
        {cal && <Calendar tab={cal} onClose={() => setCal(null)} />}
      </SideCtx.Provider>
      </TargetCtx.Provider>
      {isB && tset && (
        <TableSettings page={pageOpen} onClose={() => setTset(false)}
          onCond={() => { setTset(false); setFromHead(false); setCond(true); }}
          onCheck={() => { setTset(false); if (!chk) startCheck(); }}
          onGroups={() => { setTset(false); setGrp(true); }} />
      )}
      <PageCtx.Provider value={true}>
      <PageNavCtx.Provider value={{ back: pop, exit: exitAll, bare: isB && ovs.length === 1 }}>
      {isB && top?.k === 'cell' && top.root && ovs.length === 1 && data && (
        <Band rich data={data} colors={colors} onTap={bandTap} onPeek={(id) => peekRow(exKey(data.level, id))} onCell={openCell} />
      )}
      {top?.k === 'cell' && data && (
        <LoadGuard onClose={pop}>
        <CellPanel key={ovs.length + ':' + gen} init={top.sc} pdates={pdates} tableHours={tableHours} tableColors={colors} tableLevel={data.level}
          onClose={pop} onExit={exitAll} onStockout={(it, st, d) => openSo({ st, d, it })} onMatrix={(sc) => push({ k: 'mx', sc })}
          memo={top.memo} onMemo={(m) => saveTop({ k: 'cell', sc: top.sc, memo: m, root: top.root })} />
        </LoadGuard>
      )}
      {top?.k === 'so' && isB && (
        <StockoutB key={ovs.length} init={top.st} onClose={pop}
          onChange={(st) => saveTop({ k: 'so', st })}
          onOpenCell={(sc) => push({ k: 'cell', sc })} />
      )}
      {top?.k === 'so' && !isB && (
        <Stockout key={ovs.length} init={top.st} onClose={pop}
          onChange={(st) => saveTop({ k: 'so', st })}
          onOpenCell={(sc) => push({ k: 'cell', sc })} />
      )}
      {top?.k === 'mx' && (
        <Matrix key={ovs.length + ':' + gen} sc={top.sc} mode0={top.mode} onClose={pop} onCell={(sc) => push({ k: 'cell', sc })} onPeek={(sc) => setPeek({ sc })} />
      )}
      {top?.k === 'trend' && (
        <LoadGuard onClose={pop}><Trend key={ovs.length} onClose={pop} onBlock={(dates) => push({ k: 'cell', sc: { ...baseScope(v.path.length ? [v.path.length - 1, v.path[v.path.length - 1]] : ROOT), dates } })} /></LoadGuard>
      )}
      </PageNavCtx.Provider>
      </PageCtx.Provider>
      {isB && (
        <nav className="vtabs" aria-label="見方">
          {TABS.map(([k, l, d]) => (
            <button key={k} aria-current={tab === k ? 'page' : undefined} onClick={() => goTab(k)}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d={d} /></svg><span>{l}</span>
            </button>
          ))}
        </nav>
      )}
      {peek && <Peek key={peek.sc.node.join(':') + peek.sc.dates.join(',') + peek.sc.hours.join(',')} sc={peek.sc} label={peek.label} pdates={pdates} onClose={() => setPeek(null)} act={peekAct} />}
      <div className="dock" aria-live="polite"><Hint /><Toast /></div>
    </div>
  );
}
