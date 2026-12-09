import { lazy, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { statusText } from '../lib/cmpres';
import { resetView, useApp, LV, rowLevel, type View } from '../state/store';
import { loadDataset, clearDataset } from '../data/persist';
import { showData } from '../data/show';
import { periodLabel, hourLabel, ymdText } from '../lib/period';
import { colSelOf, openableSel, pathExcluded } from '../lib/agg';
import { sameTarget, selLabel, selOfSpec, selOfView } from '../lib/datesel';
import { ROOT, coversNode, nodeName, sameArr, sameNode, type Scope, type Node } from '../lib/scope';
import { changedKeys, followFrame, frameDiff, frameHours, type Frame } from '../lib/context';
import { money } from '../lib/fmt';
import { WHY_LONG } from '../lib/metrics';

const sgnMoney = (x: number, unit: View['unit']) => (x > 0 ? '＋' : x < 0 ? '−' : '±') + money(Math.abs(x), unit);
import { exKey, exNode } from '../lib/sql';
import { ImportScreen } from './ImportScreen';
import { SalesTable, chainOf, rankColors } from './SalesTable';
import { Sheets, type SheetKind } from './Sheets';
import { Calendar, type CalTab } from './Calendar';
import type { PanelMemo } from './panel/CellPanel';
// グラフ（ECharts）は開いたときに読み込む（最初の表示を軽くする）
const CellPanel = lazy(() => import('./panel/CellPanel').then((m) => ({ default: m.CellPanel })));
import { Toast, toast, changeView } from './toast';
import type { SoState } from './Stockout';
import { StockoutB } from './StockoutB';
import { Matrix } from './Matrix';
import { Peek, type PeekActions } from './Peek';
import { Band } from './Band';
import { Search } from './Search';
import { CondSheet } from './CondSheet';
import { ScopePick } from './ScopePick';
import { SideCtx, PageCtx, PageNavCtx } from './Shell';
import { useBack } from './useBack';
import { TableSettings } from './TableSettings';
import { MergeBar } from './MergeBar';
import { Groups } from './Groups';
import { BACK } from '../lib/back';
import { useTheme, type Theme } from './theme';
import { TargetCtx, scopeView, viewScope, type Target } from './target';
import { NOSEL, choiceOf, selCount } from '../lib/cond';
import { LoadGuard } from './LoadGuard';
import { abcActive } from '../lib/abc';
import { Hint, useHintOnce, resetHints } from './hint';


import { useTable, useCompare, useCmpRow, readyOf } from './useTable';
import { cmpKey, cmpLabel, cmpSides, mixNote, parseCmp, storeMix } from '../lib/compare';
import { CmpPage, kindOf, type Kind } from './CmpPage';
import { TrendHours } from './TrendHours';
import { dayStates } from '../lib/profiles';
import { useSql } from '../data/useSql';
import { tableWhere } from '../lib/agg';
import { dateCols } from '../lib/grain';
import { trendModeOf } from '../lib/period';
import { TREND_LABEL, trendModes } from '../lib/trend';

/** 下の切り替え（見方） */
type TabKey = 'table' | 'graph' | 'mx' | 'so' | 'cmp';
const TABS: [TabKey, string, string][] = [
  ['table', '表', 'M4 5h16v14H4zM4 10h16M4 14.5h16M10 5v14'],
  ['graph', 'グラフ', 'M5 19V11M10 19V5M15 19v-6M20 19V9'],
  ['mx', '時間帯', 'M4 4h16v16H4zM4 9.3h16M4 14.6h16M9.3 4v16M14.6 4v16'],
];

/** 重なり画面（積み重ねて、閉じると元へ戻る）。離れたときの状態も持つ */
/** root：下の切り替えから開いた画面。表の階層に合わせて出し直す */
type Ov = { k: 'cell'; sc: Scope; memo?: PanelMemo; root?: boolean } | { k: 'so'; st: SoState } | { k: 'mx'; sc: Scope; mode?: 'day' | 'wd'; root?: boolean } | { k: 'cmp'; view: 'table' | 'graph' | 'mx' } | { k: 'tl' };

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
  const cr = useCmpRow();
  const base = bq.data;
  // 表の数字・見出し・操作は、いつも同じ指定の集計に属する（UI73b-01）。
  // ready：今の指定の集計がそろった（表・並べる相手・項目を並べる行のどれも新しい・失敗していない）。そろうまで、上の帯は描かず、マスは開かない
  const ready = readyOf(tq, bq.off ? undefined : bq, cr);
  // 集計に失敗したら、前の結果を今の数字として出さない（T73b-04）
  const data = tq.error ? null : tq.data;
  const [sheet, setSheet] = useState<SheetKind>(null);
  const [cal, setCal] = useState<CalTab | null>(null);
  // 重なり画面の積み重ね：閉じると、開いた元の画面へ戻る
  // モード：見る（1つの範囲）と比べる（A と B）。それぞれの中に 表・グラフ・時間帯 がある。比べるは自分の画面（ovs の cmp）で出す
  // 推移：同じものを同じ長さのまとまりで時間の順に並べる（表＝推移の列、グラフ＝推移、時間帯＝売れる時間の動き）
  const [mode, setMode] = useState<'see' | 'cmp' | 'trend'>(() => { const x = useApp.getState().v; return x.cmp !== 'off' ? 'cmp' : x.axis === 'trend' ? 'trend' : 'see'; });
  /** 推移へ移る前の表の列（見る・比べるに戻ったら戻す） */
  const lastAxis = useRef<View['axis']>('date');
  /** 見るへ移る前の比べる相手（比べるに戻ったら戻す） */
  const lastCmp = useRef<string>('off');
  const [ovs, setOvs] = useState<Ov[]>(() => (useApp.getState().v.cmp !== 'off' ? [{ k: 'cmp', view: 'table' }] : []));
  // 分析の条件の履歴（UI-13）。条件（店・日付・時間帯・絞り込み・見ている項目・見方）を変える前の、表の指定と開いている画面をまるごと残す。
  // 「前の条件に戻す」で、直前の条件と見方に戻る（画面を閉じる「戻る」とは別）。続けて変えた分（つまみを動かしている間など）は1つにまとめる
  // 前回の続きで開いたか（保存してあった店・期間・時間帯・比べる相手が初期と違えば、最初に知らせる。どこから始まっているかを見失わない）
  const [resume, setResume] = useState(() => { const x = useApp.getState().v; return x.store >= 0 || x.period !== 'all' || x.h1 != null || x.h2 != null || x.cmp !== 'off'; });
  const [findFor, setFindFor] = useState<'swap' | 'cmp'>('swap');
  const [hist, setHist] = useState<{ v: View; ovs: Ov[]; at: number }[]>([]);
  const ovsRef = useRef(ovs);
  ovsRef.current = ovs;
  const snap = () => {
    const now = Date.now();
    setHist((h) => (h.length && now - h[h.length - 1].at < 1500 ? h : [...h.slice(-19), { v: useApp.getState().v, ovs: ovsRef.current, at: now }]));
  };
  const push = (o: Ov) => setOvs((x) => [...x, o]);
  // 比べるモードでは、いちばん下の比べる画面は閉じない（戻るは、表以外なら表へ、表なら見るモードへ）
  const pop = () => {
    if (mode === 'cmp' && ovs.length === 1 && ovs[0].k === 'cmp') { if (ovs[0].view !== 'table') setOvs([{ k: 'cmp', view: 'table' }]); else enterSee(); return; }
    if (mode === 'trend' && ovs.length === 1) { setOvs([]); return; }
    if (ovs.length > 1) toast('ひとつ前の画面に戻りました'); setOvs((x) => x.slice(0, -1));
  };
  const saveTop = (o: Ov) => setOvs((x) => x.map((p, i) => (i === x.length - 1 && p.k === o.k ? o : p)));
  const exitAll = () => setOvs(mode === 'cmp' ? [{ k: 'cmp', view: 'table' }] : []);
  const top = ovs[ovs.length - 1];
  const pageOpen = top?.k === 'cell' || top?.k === 'so' || top?.k === 'mx' || top?.k === 'cmp' || top?.k === 'tl';
  // グラフと内訳・日×時間帯を開いている間、指定（≡）はその画面の今の範囲を出し、変えるとその画面に反映する
  // （店・日付・時間帯・条件の開いている項目）。列・表示・比較などは表のまま
  const pageSc = top?.k === 'cell' ? top.memo?.sc ?? top.sc : top?.k === 'mx' ? top.sc : null;
  // ≡ の指定は、開いている画面の今の範囲を見せる。変えた値だけを表の指定（条件の正本）に書き、開いている画面はそれに合わせる
  // （同じ値まで書くと、グラフで絞った店・時間帯まで表の指定に揃って消える。lib/context.ts）
  const pageTarget: Target | null = pageSc ? {
    v: scopeView(ds, v, pageSc),
    what: 'page',
    set: (p) => {
      const cur = scopeView(ds, v, pageSc);
      const ch = changedKeys(cur, p);
      if (Object.keys(ch).length) snap();
      // 項目（階層・絞り込み）を変えたら、開いている画面の項目を替える
      if ('path' in ch || 'sel' in ch) {
        const node = viewScope(ds, { ...cur, ...ch }).node;
        setGen((g) => g + 1);
        setOvs((x) => x.map((o, i) => (i !== x.length - 1 ? o : o.k === 'cell' ? { k: 'cell', sc: { ...(o.memo?.sc ?? o.sc), node }, root: o.root } : o.k === 'mx' ? { ...o, sc: { ...o.sc, node } } : o)));
        delete ch.path; delete ch.sel;
      }
      if (!Object.keys(ch).length) return;
      // 開いている画面にも、変えた範囲だけを直接当てる。表の指定が既にその値のとき（グラフは05店・表は全店で「全店」を選ぶなど）、
      // 表の指定は変わらないので、合わせ直しが起きない。画面の今の範囲から直接変える（UI69-01）
      const fa: Frame = { store: cur.store, period: cur.period, from: cur.from, to: cur.to, h1: cur.h1, h2: cur.h2 };
      const fb: Frame = { ...fa, ...(ch as Partial<Frame>) };
      setGen((g) => g + 1);
      setOvs((x) => x.map((o, i) => {
        if (i !== x.length - 1) return o;
        if (o.k === 'cell') { const sc = followFrame(ds, fa, fb, o.memo?.sc ?? o.sc); return { k: 'cell', sc, root: o.root, memo: o.memo ? { ...o.memo, sc, orig: followFrame(ds, fa, fb, o.memo.orig) } : undefined }; }
        if (o.k === 'mx') return { ...o, sc: followFrame(ds, fa, fb, o.sc) };
        return o;
      }));
      set(ch);
    },
  } : null;
  // 表のときも同じ入口（見出し・≡）から変え、変える前を履歴に残す
  const target: Target = pageTarget ?? { v, set: (p) => { if (Object.keys(changedKeys(v, p)).length) snap(); set(p); } };
  // 表の指定（店・期間・時間帯）が変わったら、開いている画面は、変わった範囲だけを合わせる。
  // 日付だけ変えたら日付だけ。画面で絞った店・時間帯・見ている項目・見方（グラフの種類など）はそのまま（UI-07）
  const fr: Frame = { store: v.store, period: v.period, from: v.from, to: v.to, h1: v.h1, h2: v.h2 };
  const vk = JSON.stringify(fr);
  const fr0 = useRef(fr);
  const [gen, setGen] = useState(0); // 合わせ直したら、開いている画面を新しい範囲で作り直す
  useEffect(() => {
    const a = fr0.current;
    fr0.current = fr;
    if (JSON.stringify(a) === vk) return;
    const dif = frameDiff(ds, a, fr);
    setGen((g) => g + 1);
    setOvs((x) => x.map((o) => {
      if (o.k === 'cell') {
        const sc = followFrame(ds, a, fr, o.memo?.sc ?? o.sc);
        return { k: 'cell', sc, root: o.root, memo: o.memo ? { ...o.memo, sc, orig: followFrame(ds, a, fr, o.memo.orig) } : undefined };
      }
      if (o.k === 'mx') return { ...o, sc: followFrame(ds, a, fr, o.sc) };
      // 比べる：表の指定をそのまま使う（自分の範囲を持たない）
      if (o.k === 'cmp' || o.k === 'tl') return o;
      // 売り切れ：表の指定で日・店を変えたら、詳しく見ていた日・店の選択を外す（前の値が残らないように。UI69-04）
      const st = { ...o.st };
      if (dif.dates) st.d = null;
      if (dif.store) st.st = null;
      return { k: 'so', st };
    }));
  }, [vk]); // eslint-disable-line react-hooks/exhaustive-deps
  useHintOnce('tb', !!data);
  // 期間の正本（暦の指定・選んだ日・取得できた日）。画面は日の並びから期間の意味を推測しない（UI72c-02）
  const vsel = useMemo(() => selOfView(ds, v), [ds, v.period, v.from, v.to]); // eslint-disable-line react-hooks/exhaustive-deps
  const pdates = vsel.dates;
  // 読み込みのときに外した指定があれば知らせる（黙って変えない。UI75b-01）
  const notice = useApp((s) => s.notice);
  useEffect(() => { if (notice) { toast(notice); useApp.setState({ notice: null }); } }, [notice]);
  const tableHours = useMemo(() => frameHours(ds, v), [ds, v.h1, v.h2]); // eslint-disable-line react-hooks/exhaustive-deps
  const colors = useMemo(() => (data ? rankColors(data.rows, data.level, ds) : new Map<number, string>()), [data, ds]);
  const openCell = (rowId: number | null, colKey: number | null) => {
    // 集計中は開かない（前の並べ方の列の番号を、今の並べ方の列として読まないため。UI73b-01・T73b-01）
    if (!ready) { toast('集計中です。終わってから開いてください'); return; }
    // 記録のある日が無い列（記録の無い週など）は開かない。空の範囲で開くと、全期間などに広がる経路があるため（UI73-01）。
    // 表・上の帯（日ごとの柱）から開くときは、ここを通る
    if (colKey != null && (v.axis === 'date' || v.axis === 'trend')) {
      if (!openableSel(ds, v, colKey, vsel)) { toast(`${data?.colLabels?.get(colKey)?.replace(/（記録なし）$/, '') ?? 'この列'}は記録がありません（範囲はそのまま）`); return; }
    }
    const node: Node = rowId != null && data ? [data.level, rowId] : v.path.length ? [v.path.length - 1, v.path[v.path.length - 1]] : ROOT;
    push({ k: 'cell', sc: {
      node,
      store: colKey != null && v.axis === 'store' ? colKey : v.store,
      // 列のマスは、その列の範囲（日・週・月の枠・推移のまとまり）で開く（lib/agg.ts の colSelOf）
      sel: colKey != null && (v.axis === 'date' || v.axis === 'trend') ? colSelOf(ds, v, colKey, vsel) : vsel,
      hours: colKey != null && v.axis === 'hour' ? [colKey] : tableHours,
    } });
  };
  const openSo = (st: SoState = { st: null, d: null, it: null }) => push({ k: 'so', st });
  /** 開いている画面の項目だけを替える（店・日付・時間帯・見方はそのまま。UI-08） */
  const swapNode = (n: Node) => {
    snap();
    setGen((g) => g + 1);
    setOvs((x) => x.map((o, i) => {
      if (i !== x.length - 1) return o;
      if (o.k === 'cell') { const sc = { ...(o.memo?.sc ?? o.sc), node: n }; return { k: 'cell', sc, root: o.root, memo: o.memo ? { ...o.memo, sc, orig: { ...o.memo.orig, node: n }, stack: [], hl: null, dp: null } : undefined }; }
      if (o.k === 'mx') return { ...o, sc: { ...o.sc, node: n } };
      return o;
    }));
  };
  /** 前の条件に戻す（表の指定と開いている画面・見方をまるごと戻す） */
  const undo = () => {
    const h = hist[hist.length - 1];
    if (!h) return;
    setHist((x) => x.slice(0, -1));
    // 戻した条件に、開いている画面を合わせ直さない（戻すのは画面ごと）
    fr0.current = { store: h.v.store, period: h.v.period, from: h.v.from, to: h.v.to, h1: h.v.h1, h2: h.v.h2 };
    pk0.current = (h.v.path.length === 3 && h.v.sel[3]?.length === 1 ? [3, h.v.sel[3][0]] : h.v.path.length ? [h.v.path.length - 1, h.v.path[h.v.path.length - 1]] : ROOT).join();
    useApp.getState().set(h.v);
    setOvs(h.ovs);
    setGen((g) => g + 1);
    toast('前の条件に戻しました');
  };
  /** 見ている項目と範囲を、表の指定にする（表・売り切れは表の指定で範囲を決める画面）。単品なら、その単品だけの表（UI69-02） */
  const toTable = (sc: Scope) => {
    snap();
    const nv = scopeView(ds, v, sc);
    const s3 = sc.node[0] === 3 ? [sc.node[1]] : v.sel[3]?.length === 1 ? [] : v.sel[3] ?? [];
    const pathCh = nv.path.join() !== v.path.join();
    const ch = changedKeys(v, { store: nv.store, period: nv.period, from: nv.from, to: nv.to, h1: nv.h1, h2: nv.h2, path: nv.path, sel: [v.sel[0] ?? [], v.sel[1] ?? [], v.sel[2] ?? [], s3], ...(pathCh ? { flat: null } : {}) });
    if (Object.keys(ch).length) set(ch);
  };
  // 長押しのプレビュー（重なり画面の上に一時的に出す。操作を選ぶと、その画面を積む）
  const [peek, setPeek] = useState<{ sc: Scope; label?: string } | null>(null);
  const baseScope = (node: Node): Scope => ({ node, store: v.store, sel: vsel, hours: tableHours });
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
    // これと比べる：今の項目と、この項目を比べる（同じ項目どうしは比べない）
    compare: (n) => { if (!sameNode(n, tableNode)) pickCmp({ k: 'node', node: n }); enterCmp('table'); },
  };
  const [menu, setMenu] = useState(false);
  const theme = useTheme();
  const [srch, setSrch] = useState(false);
  const [cond, setCond] = useState(false);
  const [scope, setScope] = useState(false);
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
  // 表の設定（下から出る低いシート）
  const [tset, setTset] = useState(false);
  const wrapRef = useRef<HTMLElement>(null);
  // 見出しの 店・日付・時間帯 から直接開いた選択。見出しも ≡ も、いま見ている範囲（グラフなどを開いていればその画面）を替える。
  // 変えた範囲だけが変わり、表の指定にも書く（lib/context.ts。UI69-01）
  const [fromHead, setFromHead] = useState(false);
  /** 見出しの B（比べる相手の期間・店）から開いたか。開いた暦・店のシートは B を読み書きする */
  const [bOpen, setBOpen] = useState(false);
  /** 比べるタブで選んでいる種類（期間どうし・店どうし・商品どうし）。B を選ぶ前から、見出しを A・B に分ける */
  const [cmpKind, setCmpKind] = useState<Kind | null>(() => kindOf(parseCmp(useApp.getState().v.cmp)));
  const openHead = (k: 'store' | 'date' | 'hour') => {
    const same = fromHead && (k === 'store' ? sheet === 'store' : cal === (k === 'date' ? 'd' : 'h'));
    setCond(false); setSheet(null); setCal(null); setMenu(false); setTset(false);
    const wasB = bOpen; setBOpen(false);
    if (same && !wasB) return; // 開いているものをもう一度押したら閉じる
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
  useBack(tset, () => setTset(false), BACK.steps);
  useBack(chk, () => setChk(false), BACK.check);
  useBack(mg, () => setMg(false), BACK.check);
  useBack(grp, () => setGrp(false), BACK.cond);
  // 下の切り替えで開いた見方は、表と同じ階層を見ている。戻るは「上の階層へ」が先で、いちばん上まで来たら表へ戻る
  const tabRoot = ovs.length === 1 && (ovs[0].k === 'so' || ovs[0].k === 'cmp' || ovs[0].k === 'tl' || ((ovs[0].k === 'cell' || ovs[0].k === 'mx') && !!ovs[0].root));
  useBack(ovs.length, pop, tabRoot ? BACK.tab : BACK.page);
  useBack(v.path.length + (v.flat != null ? 1 : 0), upLevel, BACK.table);
  // 下の切り替え（見方）。表の今の階層・店・期間・時間帯のまま、見方だけを替える。もう一度押すと、その見方の最初に戻る
  const curNode: Node = v.path.length ? [v.path.length - 1, v.path[v.path.length - 1]] : ROOT;
  /** 表が見ている項目（単品だけに絞っていれば、その単品） */
  const tableNode: Node = v.path.length === 3 && v.sel[3]?.length === 1 ? [3, v.sel[3][0]] : curNode;
  const tab: TabKey | null = !ovs.length ? 'table' : ovs[0].k === 'cell' ? 'graph' : ovs[0].k === 'mx' ? 'mx' : ovs[0].k === 'so' ? 'so' : ovs[0].k === 'cmp' ? ovs[0].view : ovs[0].k === 'tl' ? 'mx' : null;
  /** いちばん上の画面が見ている項目と範囲（表なら null） */
  const nowScope = (): Scope | null => {
    if (!top) return null;
    if (top.k === 'cell') return top.memo?.sc ?? top.sc;
    if (top.k === 'mx') return top.sc;
    if (top.k === 'cmp' || top.k === 'tl') return baseScope(tableNode);
    // 売り切れは表の指定で範囲を決めている
    return { node: top.st.it != null ? [3, top.st.it] : tableNode, store: v.store, sel: vsel, hours: tableHours };
  };
  /** 売り切れを開く：見ている項目と範囲を表の指定にしてから、商品・店・日を選んだ状態で開く（見出しと集計が同じ範囲になる。UI-04・UI69-04） */
  const soFrom = (sc: Scope): SoState => {
    toTable(sc);
    return { st: sc.store >= 0 ? sc.store : null, d: sc.sel.dates.length === 1 ? sc.sel.dates[0] : null, it: sc.node[0] === 3 ? sc.node[1] : null };
  };
  /** 推移から出るとき、表の列を推移の前に戻す */
  const leaveTrend = () => { if (mode === 'trend' || v.axis === 'trend') set({ axis: lastAxis.current === 'trend' ? 'date' : lastAxis.current }); };
  /** 推移モードへ（見方はそのまま）。比べる相手は覚えて比べるのをやめ、表の列は推移にする */
  const enterTrend = () => {
    const vw = tab === 'graph' || tab === 'mx' ? tab : 'table';
    const cur = nowScope();
    if (cur && top?.k !== 'cmp' && top?.k !== 'tl') toTable(cur);
    if (v.cmp !== 'off') { lastCmp.current = v.cmp; set({ cmp: 'off' }); }
    if (v.axis !== 'trend') { lastAxis.current = v.axis; set({ axis: 'trend' }); }
    setMode('trend');
    goTab(vw, 'trend');
  };
  /** 比べるモードへ（見方はそのまま）。前に比べていた相手があれば戻す */
  const enterCmp = (view?: 'table' | 'graph' | 'mx') => {
    setSheet(null); setCal(null); setCond(false); setMenu(false); setChk(false); setTset(false);
    const cur = nowScope();
    if (cur && top?.k !== 'cmp' && top?.k !== 'tl') toTable(cur);
    leaveTrend();
    if (v.cmp === 'off' && lastCmp.current !== 'off') set({ cmp: lastCmp.current });
    setMode('cmp');
    setOvs([{ k: 'cmp', view: view ?? (tab === 'graph' || tab === 'mx' ? tab : 'table') }]);
    window.scrollTo(0, 0);
  };
  /** 見るモードへ（見方はそのまま）。比べる相手は覚えておき、見るの間は比べない */
  const enterSee = () => {
    const vw = top?.k === 'cmp' ? top.view : tab === 'graph' || tab === 'mx' ? tab : 'table';
    if (v.cmp !== 'off') { lastCmp.current = v.cmp; set({ cmp: 'off' }); }
    leaveTrend();
    setMode('see');
    goTab(vw, 'see');
  };
  const goTab = (k: TabKey, m: 'see' | 'cmp' | 'trend' = mode) => {
    setSheet(null); setCal(null); setCond(false); setMenu(false); setChk(false); setTset(false);
    setGen((g) => g + 1);
    if (m === 'cmp' && (k === 'table' || k === 'graph' || k === 'mx')) { setOvs([{ k: 'cmp', view: k }]); window.scrollTo(0, 0); return; }
    // 推移：表＝推移の列の表、グラフ＝推移だけのグラフ、時間帯＝売れる時間の動き（表の指定を使う）
    if (m === 'trend' && k === 'mx') { const cur = nowScope(); if (cur && top?.k !== 'tl') toTable(cur); setOvs([{ k: 'tl' }]); window.scrollTo(0, 0); return; }
    // 見方を変えても、見ている項目と範囲はそのまま（UI-01）。今いちばん上の画面の項目・範囲を、次の見方に渡す
    const cur = nowScope();
    // 表・売り切れは表の指定で範囲を決める画面なので、今の項目と範囲を表の指定にする（単品なら単品だけの表）
    if (k === 'table') { if (cur) toTable(cur); setOvs([]); }
    else if (k === 'graph') setOvs([{ k: 'cell', sc: cur ?? baseScope(tableNode), root: true }]);
    else if (k === 'mx') setOvs([{ k: 'mx', sc: cur ?? baseScope(tableNode), root: true }]);
    // 比べる：表の指定（店・期間・時間帯・項目）を A の側にする。グラフなどから来たら、その項目と範囲を表の指定にしてから
    else setOvs([{ k: 'so', st: cur ? soFrom(cur) : { st: null, d: null, it: null } }]);
    window.scrollTo(0, 0);
  };
  // 下の切り替えから開いた画面は、表の階層が変わったら（構成のグラフから中へ入ったときなど）その階層で出し直す
  // 項目だけを替え、範囲（画面で絞った店・日・時間帯）と見方はそのまま。表の項目と同じなら何もしない
  const pk = tableNode.join();
  const pk0 = useRef(pk);
  useEffect(() => {
    if (pk0.current === pk) return;
    pk0.current = pk;
    setOvs((x) => x.map((o) => {
      if (o.k === 'cell' && o.root) {
        const s0 = o.memo?.sc ?? o.sc;
        if (sameNode(s0.node, tableNode)) return o;
        setGen((g) => g + 1);
        const sc = { ...s0, node: tableNode };
        return { k: 'cell', sc, root: true, memo: o.memo ? { ...o.memo, sc, orig: { ...o.memo.orig, node: tableNode }, stack: [] } : undefined };
      }
      if (o.k === 'mx' && o.root && !sameNode(o.sc.node, tableNode)) { setGen((g) => g + 1); return { ...o, sc: { ...o.sc, node: tableNode } }; }
      return o;
    }));
  }, [pk]); // eslint-disable-line react-hooks/exhaustive-deps
  // グラフの上の帯（構成・店の比較・ABC）は表の集計なので、グラフの項目と範囲が表と同じときだけ出す（違う対象の数字を並べない。UI69-05）
  // 並べる相手（共通の設定）
  const cmpNow = parseCmp(v.cmp);
  const cmpName = cmpLabel(ds, cmpNow, (n) => nodeName(ds, n));
  const pickCmp = (c: ReturnType<typeof parseCmp>) => { snap(); if (c.k !== 'off') setCmpKind(kindOf(c)); changeView(c.k === 'off' ? '比べるのをやめました' : `${cmpLabel(ds, c, (n) => nodeName(ds, n))}と比べます`, () => set({ cmp: cmpKey(c) })); };
  const bandSame = (() => { const s = pageSc; return !!s && sameNode(s.node, curNode) && s.store === v.store && sameTarget(s.sel, vsel) && sameArr(s.hours, tableHours); })();
  const bandTap = (id: number) => { if (!data) return; if (data.level < 3) set({ path: chainOf(ds, data.level, id), flat: null }); else openCell(id, null); };

  // 見出しの文字（今の表の範囲）
  // 見出しは、いま見ている範囲（グラフ・日×時間帯を開いていれば、その画面の範囲）を出し、そこで変えるとその範囲が変わる（UI69-01）
  const hv = target.v;
  const storeTxt = hv.store < 0 ? '全店' : ds.stores[hv.store] + '店', periodTxt = periodLabel(ds, hv.period, hv.from, hv.to), hourTxt = hourLabel(hv.h1, hv.h2);
  // 上の帯の部品
  // 位置の帯：初期のまま（全店・全期間・全時間帯）の指定は控えめに、絞っている指定は色を付けて × で1つずつ外せるようにする。
  // どこを見ているかを、いつも上に出す（範囲を変えたことに気づかないまま進まない）
  const offStore = hv.store >= 0, offPeriod = hv.period !== 'all', offHour = hv.h1 != null || hv.h2 != null;
  const clr = (msg: string, p: Partial<View>) => changeView(msg, () => target.set(p), target);
  const chip = (on: boolean, label: string, txt: string, open: boolean, onOpen: () => void, clear: () => void, ctx: string, mark?: ReactNode) => (
    <span className={'pch' + (on ? ' on' : '') + (mark ? ' pcha' : '')}>
      <button aria-label={`${mark ? 'A の' : ''}${label}を替える（いま：${txt}）`} aria-expanded={open} onClick={onOpen}>{mark}{txt}<i aria-hidden="true">▾</i></button>
      {on && <button className="pcx" aria-label={`${txt}を外して${ctx}に戻す`} onClick={clear}>×</button>}
    </span>
  );
  // 比べている間は、変えている1つ（期間か店）を、見出しで A と B の2つに分ける（比べるの決まり：変えるのは1つだけ）
  // 比べるタブでは、そこで選んだ種類に合わせる（B をまだ選んでいなくても A・B に分ける）。ほかの画面では、比べている相手の種類
  const kindNow = mode === 'cmp' && cmpKind ? cmpKind : kindOf(cmpNow);
  const bKind: 'date' | 'store' | null = kindNow === 'date' || kindNow === 'store' ? kindNow : null;
  /** B をもう選んでいるか（種類が同じ比べる相手がある） */
  const bChosen = !!bKind && kindOf(cmpNow) === bKind;
  const hsel = selOfView(ds, hv);
  const bSides = useMemo(() => (bChosen && cmpNow.k === 'rel' ? cmpSides(ds, cmpNow, hsel, hv.store, tableNode, v.cpop) : null), [ds, v.cmp, v.cpop, hv.period, hv.from, hv.to, hv.store, bChosen]); // eslint-disable-line react-hooks/exhaustive-deps
  /** B の期間（選んだ期間ならその指定、前日・前週・前の期間なら、今の A からずらした日） */
  const bPeriod = !bChosen ? null : cmpNow.k === 'dates' ? cmpNow.period : bSides?.baseYmds.length ? `r:${bSides.baseYmds[0]}:${bSides.baseYmds[bSides.baseYmds.length - 1]}` : null;
  const bPeriodTxt = cmpNow.k === 'rel' ? `${['前日', '前週', '前の期間'][['day', 'wk', 'prev'].indexOf(cmpNow.mode)]}${bSides?.baseYmds.length ? '：' + ymdText(bSides.baseYmds) : ''}` : bPeriod ? periodLabel(ds, bPeriod, 0, 0) : '';
  const bStore = bChosen && cmpNow.k === 'store' ? cmpNow.store : -1;
  /** B を読み書きする相手（見出しの B から開いた暦・店のシート）。選んだら比べる相手を替える */
  const bTarget: Target = {
    v: bKind === 'store' ? { ...hv, store: bStore } : { ...hv, period: bPeriod ?? hv.period, from: 0, to: 0 },
    set: (p) => {
      if (bKind === 'store') { if (p.store != null && p.store >= 0 && p.store !== hv.store) pickCmp({ k: 'store', store: p.store }); else if (p.store != null) toast(p.store < 0 ? '比べる相手は1つの店です' : 'A と同じ店は選べません'); return; }
      if (p.period != null) { const ns = selOfSpec(ds, { period: p.period, from: p.from ?? 0, to: p.to ?? 0 }); if (sameTarget(ns, hsel)) { toast('A と同じ期間は選べません'); return; } pickCmp({ k: 'dates', period: ns.spec.period }); }
    },
  };
  const openB = (k: 'store' | 'date') => {
    const same = bOpen && (k === 'store' ? sheet === 'store' : cal === 'd');
    setCond(false); setSheet(null); setCal(null); setMenu(false); setTset(false);
    if (same) { setBOpen(false); return; }
    setBOpen(true); setFromHead(true);
    if (k === 'store') setSheet('store'); else setCal('d');
  };
  const bChip = (label: string, txt: string, k: 'store' | 'date') => (
    <span className={'pch pchb' + (bChosen ? ' on' : ' un')}>
      <button aria-label={bChosen ? `B（比べる相手）の${label}を替える（いま：${txt}）` : `B（比べる相手）の${label}を選ぶ`} aria-expanded={bOpen && (k === 'store' ? sheet === 'store' : cal === 'd')} onClick={() => openB(k)}><b className="ab">B</b>{bChosen ? txt : `${label}を選ぶ`}<i aria-hidden="true">▾</i></button>
      {bChosen && <button className="pcx" aria-label="比べるのをやめる" onClick={() => pickCmp({ k: 'off' })}>×</button>}
    </span>
  );
  // 商品どうし：階層の段を A（今の項目）と B（相手の項目）に分ける
  const nodeAB = kindNow === 'node';
  const nodeChosen = nodeAB && cmpNow.k === 'node';
  const aMark = (on: boolean) => (on ? <b className="ab">A</b> : null);
  const chips = (
    <>
      {bKind === 'store'
        ? <>{chip(offStore, '店', storeTxt, !bOpen && fromHead && sheet === 'store', () => openHead('store'), () => clr('全店に戻しました', { store: -1 }), '全店', aMark(true))}{bChip('店', bStore >= 0 ? ds.stores[bStore] + '店' : '', 'store')}</>
        : chip(offStore, '店', storeTxt, !bOpen && fromHead && sheet === 'store', () => openHead('store'), () => clr('全店に戻しました', { store: -1 }), '全店')}
      {chip(offPeriod, '日付', periodTxt, !bOpen && fromHead && cal === 'd', () => openHead('date'), () => clr('全期間に戻しました', { period: 'all', from: 0, to: 0 }), '全期間', aMark(bKind === 'date'))}
      {bKind === 'date' && bChip('期間', bPeriodTxt, 'date')}
      {chip(offHour, '時間帯', hourTxt, !bOpen && fromHead && cal === 'h', () => openHead('hour'), () => clr('全時間帯に戻しました', { h1: null, h2: null }), '全時間帯')}
    </>
  );
  /** 初期の見方から変わっているか（店・期間・時間帯・階層・絞り込み・比べる相手） */
  const moved = (x: View) => x.store >= 0 || x.period !== 'all' || x.h1 != null || x.h2 != null || x.path.length > 0 || x.flat != null || selCount(x.sel) > 0 || x.cmp !== 'off';
  /** はじめから：範囲・階層・絞り込み・比べる相手を初期に戻す（列や数字の設定はそのまま）。元に戻せる */
  const restart = () => { snap(); leaveTrend(); setMode('see'); setOvs([]); setResume(false); changeView('はじめからにしました', () => set({ store: -1, period: 'all', from: 0, to: 0, h1: null, h2: null, path: [], flat: null, sel: NOSEL, cmp: 'off' })); };
  // 日の状態（状態型）：見るの表で列が日付のとき、日の売上を同じ曜日の真ん中と比べた位置を列の頭に。比べる相手はデータ全体の同じ曜日
  const dsq = useSql(mode === 'see' && v.axis === 'date' && ds ? [`SELECT d AS sd, sum(a)::DOUBLE AS a FROM facts WHERE ${tableWhere(ds, { ...v, period: 'all', from: 0, to: 0 }).join(' AND ')} GROUP BY 1`] : null,
    ([r]) => dayStates(ds!, new Map(r.map((x) => [Number(x.sd), Number(x.a)]))), [ds]);
  const dayState = (() => {
    if (!dsq.data || mode !== 'see' || v.axis !== 'date') return undefined;
    const dc = dateCols(ds, v); if (!dc) return undefined;
    const m = new Map<number, { r: number; st: 'low' | 'mid' | 'high' | null }>();
    dc.bs.forEach((b, k) => { if (b.dates.length === 1) { const x = dsq.data!.get(b.dates[0]); if (x) m.set(k, x); } });
    return m;
  })();
  // 範囲の1行：段ごとの選び（1つなら名前、2つなら「野菜・果物」、それより多ければ「ほか n件」）と、行にする段
  const scopeTxt = (() => {
    const ch = choiceOf(v.path, v.sel);
    const nm = (l: number, ids: number[]) => (ids.length <= 2 ? ids.map((id) => ds.levels[l][id][0]).join('・') : `${ds.levels[l][ids[0]][0]} ほか${ids.length - 1}件`);
    const parts = [0, 1, 2, 3].filter((l) => ch[l].length).map((l) => nm(l, ch[l]));
    return `${parts.length ? parts.join(' › ') : '全部門'}　行：${LV[rowLevel(v)]}`;
  })();
  const searchBtn = (
    <button className="ib srb" aria-label="商品などを探す" onClick={() => setSrch(true)}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5" /><path d="M16 16l4.5 4.5" /></svg>
    </button>
  );
  const startCheck = () => { setChk(!chk); if (!chk) toast('外す行のチェックを外してください（名前を右へスワイプでも開けます）'); };
  return (
    <div className="app nb">
        {/* 上の帯は2段だけ。1段目＝範囲（店・日付・時間帯）と ⋯・≡、2段目＝階層と探す（グラフなどを開いている間は出さない） */}
        <header className="top2">
          <div className="tr1">
            <p className="hc hc2">{chips}{moved(v) && <button className="rst" onClick={restart}>はじめから</button>}</p>
            {hist.length > 0 && <button className="ib undo" aria-label="前の条件に戻す" title="前の条件に戻す" onClick={undo}><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 7H5V3M5.5 7A8 8 0 1 1 4 13" /></svg></button>}
            <button className="ib" aria-label="データと設定" aria-expanded={menu} onClick={() => { setTset(false); setMenu((x) => !x); }}>⋯</button>
            <button className="ib stpo" aria-label={pageOpen ? '表示の設定を開く' : '表の設定（列・行・数字・並べる）を開く'} aria-expanded={tset} onClick={() => { setMenu(false); setSheet(null); setCal(null); setCond(false); setTset((x) => !x); }}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h8m5 0h3M4 12h3m5 0h8M4 18h10m5 0h1" /><circle cx="14.5" cy="6" r="2" /><circle cx="9.5" cy="12" r="2" /><circle cx="16.5" cy="18" r="2" /></svg>
            </button>
          </div>
          {/* モード：見る（1つの範囲）と比べる（A と B）。下の 表・グラフ・時間帯 は、どちらのモードの中にもある */}
          <div className="mode" role="tablist" aria-label="モード">
            <button role="tab" aria-selected={mode === 'see'} onClick={() => { if (mode !== 'see') enterSee(); }}>見る</button>
            <button role="tab" aria-selected={mode === 'cmp'} onClick={() => { if (mode !== 'cmp') enterCmp(); }}>比べる</button>
            <button role="tab" aria-selected={mode === 'trend'} onClick={() => { if (mode !== 'trend') enterTrend(); }}>推移</button>
          </div>
          {/* 比べている間は、どの画面でも上に出す（黙って比べ続けない）。比べるタブの中では、その画面が出す */}
          {cmpNow.k !== 'off' && !bKind && !(kindNow === 'node' && (!pageOpen || top?.k === 'cmp')) && mode !== 'cmp' && (
            <div className="tr3">
              <span><i aria-hidden="true">⇄</i><b>{cmpName}</b>と比べています</span>
              <button onClick={() => enterCmp()}>比べる</button>
              <button onClick={() => pickCmp({ k: 'off' })}>やめる</button>
            </div>
          )}
          {(!pageOpen || top?.k === 'cmp' || top?.k === 'tl') && (
            <div className="tr2">
              {/* 範囲（部門・ライン・クラス・商品の選び方）と行の段を1行にまとめ、押すと条件の欄（D3 の条件欄の形）を開く */}
              <button className="scopeb" aria-label={`部門から商品までの選び方と行を変える（いま：${scopeTxt}）`} onClick={() => { setMenu(false); setTset(false); setSheet(null); setCal(null); setFromHead(false); setCond(true); }}>
                {nodeAB && <b className="ab">A</b>}<span>{scopeTxt}</span><i aria-hidden="true">▾</i>
              </button>
              {(v.path.length > 0 || selCount(v.sel) > 0 || v.flat != null) && <button className="ib scopex" aria-label="全部門・行：部門に戻す" onClick={() => changeView('全部門に戻しました', () => set({ path: [], sel: NOSEL, flat: null }))}>×</button>}
              {nodeAB && (
                <span className={'pch pchb crb' + (nodeChosen ? ' on' : ' un')}>
                  <button aria-label={nodeChosen ? `B（比べる相手）の商品を替える（いま：${cmpName}）` : 'B（比べる相手）の商品を選ぶ'} onClick={() => { setFindFor('cmp'); setSrch(true); }}><b className="ab">B</b>{nodeChosen ? cmpName : '商品を選ぶ'}<i aria-hidden="true">▾</i></button>
                  {nodeChosen && <button className="pcx" aria-label="比べるのをやめる" onClick={() => pickCmp({ k: 'off' })}>×</button>}
                </span>
              )}
              {!nodeAB && searchBtn}
            </div>
          )}
        </header>
      {resume && data && (
        <div className="exb rsm" role="status">
          <span>前回の続きで開いています（{storeTxt}・{periodTxt}・{hourTxt}{cmpNow.k !== 'off' ? `・${cmpName}と比べる` : ''}）</span>
          <button onClick={() => setResume(false)}>このまま続ける</button>
          <button onClick={restart}>はじめから</button>
        </div>
      )}
      {menu && (
        <div className="menu">
          <p className="mut">データ：{ds.dates[0]?.label}〜{ds.dates[ds.dates.length - 1]?.label}・{ds.stores.length}店・{ds.files.length}ファイル（{new Date(ds.importedAt).toLocaleString('ja-JP')} 読み込み）</p>
          <div className="menuth" role="group" aria-label="画面の明るさ"><span className="mut">画面の明るさ</span>
            {([['auto', '自動'], ['dark', '暗い'], ['light', '明るい']] as [Theme, string][]).map(([k, l]) => <button key={k} aria-pressed={theme.t === k} onClick={() => theme.set(k)}>{l}</button>)}</div>
          <button onClick={() => { setMenu(false); setGrp(true); }}>同じ単品をまとめる（まとめた単品・候補）{ds.groups?.length ? `：${ds.groups.length}件` : ''}</button>
          <button onClick={() => { setMenu(false); onImport(); }}>別のデータを読み込む</button>
          <button onClick={() => { setMenu(false); resetHints(); toast('操作のヒントを、また最初から出します'); }}>操作のヒントをもう一度見る</button>
          <button className="danger" onClick={async () => { if (confirm('この端末に保存した売上データと、表の条件・同じ単品のまとめなどの設定をすべて消しますか？')) { await clearDataset(); resetView(); location.reload(); } }}>保存したデータを消す</button>
        </div>
      )}
      {/* グラフと内訳などを開いている間は、表の部分を隠して（消さずに）その場所に出す。戻ると表は離れたときのまま */}
      <div className="tbarea" hidden={pageOpen}>
      {data && pathExcluded(ds, v) && (
        <p className="exn">「{ds.levels[v.path.length - 1][v.path[v.path.length - 1]][0]}」は集計から外しています。中身はそのまま表示しています。</p>
      )}
      {/* 日の並べ方（日・週・月）を、数字のすぐ上で切り替える（表の設定の奥だけに置かない。UI73-09）。グラフの日別と同じ設定 */}
      {/* 指定した期間に取り込んだ日が無い：期間はそのまま、記録が無いことを出す。全期間へは自分で切り替える（UI75b-01・INV-D01） */}
      {!vsel.dates.length && <p className="exn" role="status">{selLabel(ds, vsel)}（対象{vsel.calendar.length}日・取得0日）は、このデータに記録がありません。<button className="link" onClick={() => changeView('全期間にしました', () => set({ period: 'all', from: 0, to: 0 }))}>全期間を見る</button></p>}
      {/* 推移の表：グラフ・時間帯と同じ並べ方（日別・同曜日別・週別）。今の区間で意味のある2つだけ */}
      {mode === 'trend' && trendModes(vsel.calendar).length > 1 && (
        <div className="gbq tmq" role="group" aria-label="推移の並べ方">
          {trendModes(vsel.calendar).map((k) => <button key={k} aria-pressed={trendModeOf(vsel.calendar, v.tm) === k} onClick={() => set({ tm: k })}>{TREND_LABEL[k]}</button>)}
        </div>
      )}
      {/* 見るの表の列：日付（範囲の中の日ごと）・時間帯・店。数字のすぐ上で切り替える（表の設定には置かない。同じボタンを2か所に置かない） */}
      {mode === 'see' && (
        <div className="seg tgr axq" role="group" aria-label="表の列">
          {([['date', '日付'], ['hour', '時間帯'], ['store', '店']] as const).map(([x, l]) => <button key={x} aria-pressed={v.axis === x} onClick={() => changeView(`列を${l}にしました`, () => set({ axis: x, store: x === 'store' ? -1 : v.store }))}>{l}</button>)}
        </div>
      )}
      {/* 日付の列はいつも日ごと。週・月は推移（lib/grain.ts dateCols）。合計・1日平均や列の並びのボタンは置かない（意味の無い選択肢を出さない） */}
      {cmpNow.k !== 'off' && (
        <div className="exb cmpbar">
          <span>{cmpNow.k === 'node' ? <>並べる相手：<b>{cmpName}</b>。表の「計」の下に、相手の行と差（今−相手）の行を出しています（同じ店・期間・時間帯・列）。行ごとの差は、行の中身が違うため出しません{cmpNow.k === 'node' && !sameNode(cmpNow.node, curNode) && (coversNode(ds, curNode, cmpNow.node) ? `。${cmpName}は今（${nodeName(ds, curNode)}）の内訳です（別々のものどうしではありません）` : coversNode(ds, cmpNow.node, curNode) ? `。今（${nodeName(ds, curNode)}）は${cmpName}の内訳です` : '')}</>
            : bq.stale ? '並べる相手を集計中…' : bq.error ? `並べる相手を集計できませんでした：${bq.error}` : base
            ? <>並べる相手：<b>{cmpName}</b>{cmpNow.k !== 'store' && base.from ? <>（{base.from === base.to ? base.from : `${base.from}〜${base.to}`}）</> : null}
              {cmpNow.k === 'store' ? `・両方の店に記録がある日だけ（${base.want}日のうち${base.n}日）` : ''}
              {`・数えた範囲 今 ${base.sides.cur.length}店×日（${base.sides.curDays}日）／相手 ${base.sides.base.length}店×日（${base.sides.baseDays}日）`}
              {base.sides.popCount && base.sides.popCount.curUsed < base.sides.popCount.curAll ? '・差の列は比べた店×日だけで出します（表のマスと計は、通常の実績の合計）' : ''}
              {base.sides.part === 'base-in-cur' ? `・相手は今の内訳です（別々の店どうしではありません）` : ''}
              {v.store < 0 && !storeMix(base.sides).sameDays && (base.sides.pop !== 'all' || storeMix(base.sides).same) ? `・${mixNote(ds, storeMix(base.sides))}` : ''}
              {/* 要約は比較結果の正本（base.res）から読む。差・要因を画面で計算し直さない（lib/cmpres.ts） */}
              {base.res.status === 'net-zero' ? `・${statusText('net-zero', '', '')}` : <>　金額の差{base.res.scale === 'day' ? '（1日平均）' : ''} <b>{base.res.amt.diff.v == null ? '—' : sgnMoney(base.res.amt.diff.v, v.unit)}</b>
              {base.res.forced ? <>（日数が違うので、差の列も1日平均です。今 {base.res.amt.cur.v == null ? '—' : money(base.res.amt.cur.v, v.unit)}・相手 {base.res.amt.base.v == null ? '—' : money(base.res.amt.base.v, v.unit)}）</>
                : base.res.decomp.qty.v != null && base.res.decomp.price.v != null
                  ? <>（数量で {sgnMoney(base.res.decomp.qty.v, v.unit)}・単価で {sgnMoney(base.res.decomp.price.v, v.unit)}。単価の分には、商品の組み合わせの変化も入ります）</>
                  : <>（数量と単価には分けられません：{WHY_LONG[base.res.decomp.qty.why!]}）</>}。「差」の見出しで落ちた順・伸びた順</>}</>
            : <>{statusText(bq.status ?? (bq.empty === 'cur' ? 'no-cur' : 'no-base'), `${v.store < 0 ? '全店' : ds.stores[v.store] + '店'}・${selLabel(ds, vsel)}`, cmpName)}</>}</span>
          <button onClick={() => enterCmp()}>変える</button>
          <button onClick={() => pickCmp({ k: 'off' })}>やめる</button>
        </div>
      )}
      {/* 絞り込みは上の範囲の1行に出す（同じことを2か所に書かない） */}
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
      {/* 条件を変えて、今の条件の結果がまだ来ていない間は、表を薄くして触れなくする（前の条件の数字を、今の条件の数字として見せない） */}
      <main className={'wrap' + (tq.stale || (!bq.off && bq.stale) || cr.stale ? ' stale' : '')} aria-busy={tq.stale || (!bq.off && bq.stale) || cr.stale} ref={wrapRef}>{tq.error && <p className="err pad">集計できませんでした：{tq.error}</p>}{data ? <><SalesTable dayState={dayState} onScope={() => setScope(true)} data={data} cmpRow={v.metric === 'l' || !ready ? null : cr.data} base={bq.off || v.metric === 'l' || cmpNow.k === 'node' ? undefined : ready ? base : null} color={colors} onCell={openCell} onPeek={peekRow} chk={chk} setChk={setChk} mg={mg} setMg={setMg} picked={pickedSet} onPick={(id) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]))} wrapRef={wrapRef} /></> : <p className="mut pad">集計中…</p>}</main>
      {mg && !pageOpen && <MergeBar ids={picked} onDone={() => setPicked([])} onClose={() => setMg(false)} onList={() => setGrp(true)} />}
      </div>
      <TargetCtx.Provider value={target}>
      <SideCtx.Provider value={{ side: true }}>
        <TargetCtx.Provider value={bOpen ? bTarget : target}>
        <Sheets kind={sheet} onClose={() => { setSheet(null); setBOpen(false); }} />
        {cal && <Calendar key={bOpen ? 'b' : 'a'} tab={cal} block={bOpen && bKind === 'date' ? hsel.calendar : undefined} onClose={() => { setCal(null); setBOpen(false); }} />}
        </TargetCtx.Provider>
        {cond && <CondSheet onClose={() => setCond(false)} />}
        {grp && <Groups onClose={() => setGrp(false)} onPickInTable={() => {
          // 表に戻り、行が商品でなければ商品にしてから、まとめるチェックを出す
          setGrp(false); exitAll();
          if (data && data.level !== 3) set({ flat: 3, sk: 'tot', sd: 'd', sx: false });
          setMg(true); toast('まとめる商品を選んでください（同じクラスの中の商品どうし）');
        }} />}
        {scope && <ScopePick onClose={() => setScope(false)} />}
      {srch && <Search onClose={() => setSrch(false)} onPick={(n) => { setSrch(false); if (findFor === 'cmp') { setFindFor('swap'); pickCmp({ k: 'node', node: n }); } else if (pageSc) swapNode(n); else setPeek({ sc: baseScope(n) }); }} />}
      </SideCtx.Provider>
      </TargetCtx.Provider>
      {tset && (
        <TableSettings page={pageOpen} onClose={() => setTset(false)}
          onCheck={() => { setTset(false); if (!chk) startCheck(); }}
          onGroups={() => { setTset(false); setGrp(true); }} />
      )}
      <PageCtx.Provider value={true}>
      <PageNavCtx.Provider value={{ back: pop, exit: exitAll, bare: ovs.length === 1 }}>
      {top?.k === 'cell' && top.root && ovs.length === 1 && data && bandSame && mode !== 'trend' && (
        ready ? <Band data={data} colors={colors} onTap={bandTap} onPeek={(id) => peekRow(exKey(data.level, id))} onCell={openCell} /> : <p className="mut pad bandwait">集計中…（終わるまで上の帯は出しません）</p>
      )}
      {top?.k === 'cell' && data && (
        <LoadGuard onClose={pop}>
        <CellPanel key={ovs.length + ':' + gen} trendOnly={mode === 'trend'} init={top.sc} psel={vsel} tableHours={tableHours}
          onClose={pop} onExit={exitAll} onStockout={(sc) => openSo(soFrom(sc))} onMatrix={(sc) => push({ k: 'mx', sc })} onFind={() => { setFindFor('swap'); setSrch(true); }}
          onCmp={() => enterCmp()} onCmpOff={() => pickCmp({ k: 'off' })}
          memo={top.memo} onMemo={(m) => saveTop({ k: 'cell', sc: top.sc, memo: m, root: top.root })} />
        </LoadGuard>
      )}
      {top?.k === 'cmp' && data && (
        <CmpPage sc={baseScope(tableNode)} view={top.view} kind={cmpKind} setKind={setCmpKind} onPick={pickCmp} onOpenB={(k) => { if (k === 'node') { setFindFor('cmp'); setSrch(true); } else openB(k); }}
          base={bq.data} level={data?.level ?? null} onDrill={(id) => { if (data && data.level < 3) changeView(`${ds.levels[data.level][id][0]}の中を比べます`, () => set({ path: chainOf(ds, data.level, id), flat: null })); }} />
      )}
      {top?.k === 'tl' && data && <div className="tlpg"><TrendHours sc={baseScope(tableNode)} psel={vsel} /></div>}
      {top?.k === 'so' && (
        <StockoutB key={ovs.length + ':' + gen} init={top.st} onClose={pop}
          onChange={(st) => saveTop({ k: 'so', st })}
          onOpenCell={(sc) => push({ k: 'cell', sc })} />
      )}
      {/* 見るの時間帯：日×時間帯と、最後に売れた時刻（売り切れの疑い）。売り切れはこの中から開く */}
      {top?.k === 'mx' && top.root && ovs.length === 1 && mode === 'see' && (
        <div className="sobtn mxso"><button onClick={() => openSo(soFrom(top.sc))}>最後に売れた時刻（売り切れの疑い）›</button></div>
      )}
      {top?.k === 'mx' && (
        <Matrix key={ovs.length + ':' + gen} sc={top.sc} mode0={top.mode} onMode={(m) => saveTop({ ...top, mode: m })} onClose={pop} onCell={(sc) => push({ k: 'cell', sc })} onPeek={(sc) => setPeek({ sc })} />
      )}
      </PageNavCtx.Provider>
      </PageCtx.Provider>
        <nav className="vtabs" aria-label="見方">
          {TABS.map(([k, l, d]) => (
            <button key={k} aria-current={tab === k ? 'page' : undefined} onClick={() => goTab(k)}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d={d} /></svg><span>{l}</span>
            </button>
          ))}
        </nav>
      {peek && <Peek key={peek.sc.node.join(':') + peek.sc.sel.dates.join(',') + peek.sc.hours.join(',')} sc={peek.sc} label={peek.label} pdates={pdates} onClose={() => setPeek(null)} act={peekAct} />}
      <div className="dock" aria-live="polite"><Hint /><Toast /></div>
    </div>
  );
}
