import { lazy, useEffect, useMemo, useRef, useState } from 'react';
import { resetView, useApp, LV, type View } from '../state/store';
import { loadDataset, clearDataset } from '../data/persist';
import { showData } from '../data/show';
import { periodLabel, hourLabel, viewDays, trendBlocks } from '../lib/period';
import { pathExcluded } from '../lib/agg';
import { ROOT, type Scope, type Node } from '../lib/scope';
import { changedKeys, followFrame, frameDiff, frameHours, type Frame } from '../lib/context';
import { money } from '../lib/fmt';
import { decompose, WHY_LONG } from '../lib/metrics';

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
import { NOSEL, selCount } from '../lib/cond';
import { LoadGuard } from './LoadGuard';
import { abcActive } from '../lib/abc';
import { Hint, useHintOnce, resetHints } from './hint';


import { useTable, useCompare } from './useTable';
import { CMP_LABEL } from '../lib/compare';

/** 下の切り替え（見方） */
type TabKey = 'table' | 'graph' | 'mx' | 'so';
const TABS: [TabKey, string, string][] = [
  ['table', '表', 'M4 5h16v14H4zM4 10h16M4 14.5h16M10 5v14'],
  ['graph', 'グラフ', 'M5 19V11M10 19V5M15 19v-6M20 19V9'],
  ['mx', '日×時間', 'M4 4h16v16H4zM4 9.3h16M4 14.6h16M9.3 4v16M14.6 4v16'],
  ['so', '売り切れ', 'M12 4l9 16H3zM12 10v4M12 17v.5'],
];

/** 重なり画面（積み重ねて、閉じると元へ戻る）。離れたときの状態も持つ */
/** root：下の切り替えから開いた画面。表の階層に合わせて出し直す */
type Ov = { k: 'cell'; sc: Scope; memo?: PanelMemo; root?: boolean } | { k: 'so'; st: SoState } | { k: 'mx'; sc: Scope; mode?: 'day' | 'wd'; root?: boolean };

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
  const pageOpen = top?.k === 'cell' || top?.k === 'so' || top?.k === 'mx';
  // グラフと内訳・日×時間帯を開いている間、指定（≡）はその画面の今の範囲を出し、変えるとその画面に反映する
  // （店・日付・時間帯・条件の開いている項目）。列・表示・比較などは表のまま
  const pageSc = top?.k === 'cell' ? top.memo?.sc ?? top.sc : top?.k === 'mx' ? top.sc : null;
  // ≡ の指定は、開いている画面の今の範囲を見せる。変えた値だけを表の指定（条件の正本）に書き、開いている画面はそれに合わせる
  // （同じ値まで書くと、グラフで絞った店・時間帯まで表の指定に揃って消える。lib/context.ts）
  const target: Target | null = pageSc ? {
    v: scopeView(ds, v, pageSc),
    what: 'page',
    set: (p) => {
      const cur = scopeView(ds, v, pageSc);
      const ch = changedKeys(cur, p);
      // 項目（階層・絞り込み）を変えたら、開いている画面の項目を替える
      if ('path' in ch || 'sel' in ch) {
        const node = viewScope(ds, { ...cur, ...ch }).node;
        setGen((g) => g + 1);
        setOvs((x) => x.map((o, i) => (i !== x.length - 1 ? o : o.k === 'cell' ? { k: 'cell', sc: { ...(o.memo?.sc ?? o.sc), node }, root: o.root } : o.k === 'mx' ? { ...o, sc: { ...o.sc, node } } : o)));
        delete ch.path; delete ch.sel;
      }
      if (Object.keys(ch).length) set(ch);
    },
  } : null;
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
      // 売り切れ：グラフから持ってきた日・店は、表の指定でその範囲を変えたら外す
      const st = { ...o.st };
      if (dif.dates) { delete st.dates; st.d = null; }
      if (dif.store) delete st.store;
      return { k: 'so', st };
    }));
  }, [vk]); // eslint-disable-line react-hooks/exhaustive-deps
  useHintOnce('tb', !!data);
  const pdates = useMemo(() => viewDays(ds, v), [ds, v.period, v.from, v.to, v.cmp]); // eslint-disable-line react-hooks/exhaustive-deps
  const tableHours = useMemo(() => frameHours(ds, v), [ds, v.h1, v.h2]); // eslint-disable-line react-hooks/exhaustive-deps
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
  // 見出しの 店・日付・時間帯 から直接開いた選択。見出しは表の指定なので、グラフなどを開いていても表を替える
  // （開いている画面は、表の店・期間・時間帯に合わせ直る）。≡ から開いた選択は、開いている画面の範囲を替える
  const [fromHead, setFromHead] = useState(false);
  const openHead = (k: 'store' | 'date' | 'hour') => {
    const same = fromHead && (k === 'store' ? sheet === 'store' : cal === (k === 'date' ? 'd' : 'h'));
    setCond(false); setSheet(null); setCal(null); setMenu(false); setTset(false);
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
  useBack(tset, () => setTset(false), BACK.steps);
  useBack(chk, () => setChk(false), BACK.check);
  useBack(mg, () => setMg(false), BACK.check);
  useBack(grp, () => setGrp(false), BACK.cond);
  // 下の切り替えで開いた見方は、表と同じ階層を見ている。戻るは「上の階層へ」が先で、いちばん上まで来たら表へ戻る
  const tabRoot = ovs.length === 1 && (ovs[0].k === 'so' || ((ovs[0].k === 'cell' || ovs[0].k === 'mx') && !!ovs[0].root));
  useBack(ovs.length, pop, tabRoot ? BACK.tab : BACK.page);
  useBack(v.path.length + (v.flat != null ? 1 : 0), upLevel, BACK.table);
  // 下の切り替え（見方）。表の今の階層・店・期間・時間帯のまま、見方だけを替える。もう一度押すと、その見方の最初に戻る
  const curNode: Node = v.path.length ? [v.path.length - 1, v.path[v.path.length - 1]] : ROOT;
  const tab: TabKey | null = !ovs.length ? 'table' : ovs[0].k === 'cell' ? 'graph' : ovs[0].k === 'mx' ? 'mx' : ovs[0].k === 'so' ? 'so' : null;
  /** いちばん上の画面が見ている項目と範囲（表なら null） */
  const nowScope = (): Scope | null => {
    if (!top) return null;
    if (top.k === 'cell') return top.memo?.sc ?? top.sc;
    if (top.k === 'mx') return top.sc;
    const s = top.st;
    return { node: s.it != null ? [3, s.it] : curNode, store: s.store ?? (s.st != null ? s.st : v.store), dates: s.dates ?? (s.d != null ? [s.d] : pdates), hours: tableHours };
  };
  /** 項目と範囲から、売り切れの画面の始めの状態（商品・店・日を引き継ぐ。UI-04） */
  const soFrom = (sc: Scope): SoState => ({
    st: sc.store >= 0 ? sc.store : null, d: sc.dates.length === 1 ? sc.dates[0] : null, it: sc.node[0] === 3 ? sc.node[1] : null,
    ...(sc.dates.join() !== pdates.join() ? { dates: sc.dates } : {}), ...(sc.store !== v.store ? { store: sc.store } : {}),
  });
  const goTab = (k: TabKey) => {
    setSheet(null); setCal(null); setCond(false); setMenu(false); setChk(false); setTset(false);
    setGen((g) => g + 1);
    // 見方を変えても、見ている項目と範囲はそのまま（UI-01）。今いちばん上の画面の項目・範囲を、次の見方に渡す
    const cur = nowScope();
    // 表・売り切れは表の指定で範囲を決める画面なので、今の項目の階層・範囲を表の指定にする（単品はそのクラス。単品だけには絞らない）
    const toTable = (sc: Scope) => {
      const nv = scopeView(ds, v, sc);
      const ch = changedKeys(v, { store: nv.store, period: nv.period, from: nv.from, to: nv.to, h1: nv.h1, h2: nv.h2, path: nv.path, flat: nv.flat });
      if (Object.keys(ch).length) set(ch);
    };
    if (k === 'table') { if (cur) toTable(cur); setOvs([]); }
    else if (k === 'graph') setOvs([{ k: 'cell', sc: cur ?? baseScope(curNode), root: true }]);
    else if (k === 'mx') setOvs([{ k: 'mx', sc: cur ?? baseScope(curNode), root: true }]);
    else {
      if (cur) toTable(cur);
      setOvs([{ k: 'so', st: cur ? { st: cur.store >= 0 ? cur.store : null, d: cur.dates.length === 1 ? cur.dates[0] : null, it: cur.node[0] === 3 ? cur.node[1] : null } : { st: null, d: null, it: null } }]);
    }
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
  const crumb = [{ i: 0, n: '全部門' }, ...v.path.map((id, l) => ({ i: l + 1, n: ds.levels[l][id][0] }))];
  // 上の帯の部品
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
  return (
    <div className="app nb">
        {/* 上の帯は2段だけ。1段目＝範囲（店・日付・時間帯）と ⋯・≡、2段目＝階層と探す（グラフなどを開いている間は出さない） */}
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
      {v.cmp !== 'off' && (
        <div className="exb cmpbar">
          <span>{bq.stale ? '比べる期間を集計中…' : bq.error ? `比べる期間を集計できませんでした：${bq.error}` : base
            ? <>比べる期間：<b>{base.from}〜{base.to}</b>（{CMP_LABEL[v.cmp]}{!base.full ? `・同じ店で両方の日がそろった分だけで比べる（${base.n < base.want ? `${base.want}日のうち${base.n}日` : '一部の店の日を除く'}）` : ''}）　金額の差 <b>{sgnMoney(base.ctot[1] - base.tot[1], v.unit)}</b>{(() => {
              // 数量の分・単価の分（metrics.ts の decompose。足すと金額の差。部門などの単価の分には商品の組み合わせの変化も入る）
              const dc = decompose(base.tot[0], base.tot[1], base.ctot[0], base.ctot[1]);
              return dc.qty.v != null && dc.price.v != null
                ? <>（数量で {sgnMoney(dc.qty.v, v.unit)}・単価で {sgnMoney(dc.price.v, v.unit)}。単価の分には、商品の組み合わせの変化も入ります）</>
                : <>（数量と単価には分けられません：{WHY_LONG[dc.qty.why!]}）</>;
            })()}。「差」の見出しで落ちた順・伸びた順</>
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
      {/* 条件を変えて、今の条件の結果がまだ来ていない間は、表を薄くして触れなくする（前の条件の数字を、今の条件の数字として見せない） */}
      <main className={'wrap' + (tq.stale || (!bq.off && bq.stale) ? ' stale' : '')} aria-busy={tq.stale || (!bq.off && bq.stale)} ref={wrapRef}>{tq.error && <p className="err pad">集計できませんでした：{tq.error}</p>}{data ? <><SalesTable onScope={() => setScope(true)} data={data} base={bq.off || v.metric === 'l' ? undefined : base} color={colors} onCell={openCell} onPeek={peekRow} chk={chk} setChk={setChk} mg={mg} setMg={setMg} picked={pickedSet} onPick={(id) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]))} wrapRef={wrapRef} /></> : <p className="mut pad">集計中…</p>}</main>
      {mg && !pageOpen && <MergeBar ids={picked} onDone={() => setPicked([])} onClose={() => setMg(false)} onList={() => setGrp(true)} />}
      </div>
      <TargetCtx.Provider value={fromHead && (sheet || cal) ? null : target}>
      <SideCtx.Provider value={{ side: true }}>
        <Sheets kind={sheet} onClose={() => setSheet(null)} />
        {cond && <CondSheet onClose={() => setCond(false)} />}
        {grp && <Groups onClose={() => setGrp(false)} onPickInTable={() => {
          // 表に戻り、行が商品でなければ商品にしてから、まとめるチェックを出す
          setGrp(false); exitAll();
          if (data && data.level !== 3) set({ flat: 3, sk: 'tot', sd: 'd', sx: false });
          setMg(true); toast('まとめる商品を選んでください（同じクラスの中の商品どうし）');
        }} />}
        {scope && <ScopePick onClose={() => setScope(false)} />}
      {srch && <Search onClose={() => setSrch(false)} onPick={(n) => { setSrch(false); setPeek({ sc: baseScope(n) }); }} />}
        {cal && <Calendar tab={cal} onClose={() => setCal(null)} />}
      </SideCtx.Provider>
      </TargetCtx.Provider>
      {tset && (
        <TableSettings page={pageOpen} onClose={() => setTset(false)}
          onCond={() => { setTset(false); setFromHead(false); setCond(true); }}
          onCheck={() => { setTset(false); if (!chk) startCheck(); }}
          onGroups={() => { setTset(false); setGrp(true); }} />
      )}
      <PageCtx.Provider value={true}>
      <PageNavCtx.Provider value={{ back: pop, exit: exitAll, bare: ovs.length === 1 }}>
      {top?.k === 'cell' && top.root && ovs.length === 1 && data && (
        <Band data={data} colors={colors} onTap={bandTap} onPeek={(id) => peekRow(exKey(data.level, id))} onCell={openCell} />
      )}
      {top?.k === 'cell' && data && (
        <LoadGuard onClose={pop}>
        <CellPanel key={ovs.length + ':' + gen} init={top.sc} pdates={pdates} tableHours={tableHours}
          onClose={pop} onExit={exitAll} onStockout={(sc) => openSo(soFrom(sc))} onMatrix={(sc) => push({ k: 'mx', sc })}
          memo={top.memo} onMemo={(m) => saveTop({ k: 'cell', sc: top.sc, memo: m, root: top.root })} />
        </LoadGuard>
      )}
      {top?.k === 'so' && (
        <StockoutB key={ovs.length + ':' + gen} init={top.st} onClose={pop}
          onChange={(st) => saveTop({ k: 'so', st })}
          onOpenCell={(sc) => push({ k: 'cell', sc })} />
      )}
      {top?.k === 'mx' && (
        <Matrix key={ovs.length + ':' + gen} sc={top.sc} mode0={top.mode} onClose={pop} onCell={(sc) => push({ k: 'cell', sc })} onPeek={(sc) => setPeek({ sc })} />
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
      {peek && <Peek key={peek.sc.node.join(':') + peek.sc.dates.join(',') + peek.sc.hours.join(',')} sc={peek.sc} label={peek.label} pdates={pdates} onClose={() => setPeek(null)} act={peekAct} />}
      <div className="dock" aria-live="polite"><Hint /><Toast /></div>
    </div>
  );
}
