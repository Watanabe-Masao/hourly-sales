// 比べる期間：今の期間を「1日前（前日）」「1週間前（同じ曜日）」「前の同じ日数」にずらす
import type { Dataset } from '../data/importer';
import { periodLabel } from './period';
import { selOfSpec, type DateSelection } from './datesel';

export type CmpMode = 'off' | 'day' | 'prev' | 'wk';
export const CMP_LABEL: Record<CmpMode, string> = { off: 'なし', day: '前日', prev: '前の期間（同じ日数）', wk: '前週（同じ曜日）' };
/** ずらす日数：前日＝1日、前週＝7日、前の期間＝期間の暦日数 */
const shiftOf = (mode: CmpMode, span: number) => (mode === 'wk' ? 7 : mode === 'day' ? 1 : span);

const addDays = (ymd: string, n: number) => {
  const d = new Date(Date.UTC(+ymd.slice(0, 4), +ymd.slice(5, 7) - 1, +ymd.slice(8, 10) + n));
  return d.toISOString().slice(0, 10);
};

/** 比べる日（データにある日だけ）。暦の日数 span で決める：前の期間＝期間の暦日数だけ前、前週＝7日前 */
export function compareDates(ds: Dataset, pdates: number[], mode: CmpMode): { dates: number[]; want: number } {
  if (mode === 'off' || !pdates.length) return { dates: [], want: 0 };
  const a = ds.dates[pdates[0]].ymd, b = ds.dates[pdates[pdates.length - 1]].ymd;
  const span = Math.round((Date.parse(b) - Date.parse(a)) / 864e5) + 1;
  const shift = shiftOf(mode, span);
  const idx = new Map(ds.dates.map((d, i) => [d.ymd, i]));
  const out: number[] = [];
  for (const p of pdates) { const j = idx.get(addDays(ds.dates[p].ymd, -shift)); if (j != null) out.push(j); }
  return { dates: out, want: pdates.length };
}

/** 店・日の組を 1 つの数にする（SQL で (store, d) を IN で選ぶため） */
export const SD = 100000;
const sdCache = new WeakMap<object, Set<number>>();
/** 売上のある店・日の組 */
export function storeDays(ds: Dataset): Set<number> {
  let s = sdCache.get(ds.facts);
  if (!s) { s = new Set(); const f = ds.facts; for (let i = 0; i < f.d.length; i++) s.add(f.store[i] * SD + f.d[i]); sdCache.set(ds.facts, s); }
  return s;
}

/**
 * 比べる組：同じ店で、今の日と比べる日の両方に売上がある組だけ。
 * 差・増減率・差の並べ替えは、今の側も比べる側も、この組だけで集計する（片方しかない日で差を作らない）
 */
export function comparePairs(ds: Dataset, pdates: number[], mode: CmpMode, store: number, shiftDays?: number) {
  if (mode === 'off' || !pdates.length) return { cur: [] as number[], base: [] as number[], n: 0, want: mode === 'off' ? 0 : pdates.length, have: 0, from: '', to: '' };
  const has = storeDays(ds);
  const idx = new Map(ds.dates.map((d, i) => [d.ymd, i]));
  const a = ds.dates[pdates[0]].ymd, b = ds.dates[pdates[pdates.length - 1]].ymd;
  const shift = shiftDays ?? shiftOf(mode, Math.round((Date.parse(b) - Date.parse(a)) / 864e5) + 1);
  const stores = store >= 0 ? [store] : ds.stores.map((_, i) => i);
  const cur: number[] = [], base: number[] = [], days = new Set<number>(), bdays: number[] = [];
  let have = 0;
  for (const s of stores) for (const p of pdates) {
    if (!has.has(s * SD + p)) continue;
    have++;
    const j = idx.get(addDays(ds.dates[p].ymd, -shift));
    if (j == null || !has.has(s * SD + j)) continue;
    cur.push(s * SD + p); base.push(s * SD + j); days.add(p); bdays.push(j);
  }
  bdays.sort((x, y) => x - y);
  return { cur, base, n: days.size, want: pdates.length, have, from: bdays.length ? ds.dates[bdays[0]].label : '', to: bdays.length ? ds.dates[bdays[bdays.length - 1]].label : '' };
}


/** 比（今÷比べる期間）。比べるものがなければ null */
export const ratio = (cur: number, base: number | undefined) => (base && base > 0 && Number.isFinite(cur) ? cur / base : null);

// ---------------------------------------------------------------- 共通の「並べる」（品質基準 v2.0 CA01〜CA08）
//
// 並べる相手は1つの設定（表の指定の cmp）に持つ。表・グラフ・日×時間帯で同じ設定を使い、見方を変えても消えない。
// 並べる相手の種類：日付（前日・前週・前の期間＝相対／選んだ期間＝固定）・店・項目（商品・部門など）。
// どの種類も「基準の店×日の組」と「相手の店×日の組」（と項目）に直して、同じ集計で数える。
//  ・前日・前週・前の期間：同じ店で両方の日に記録がある組だけ（片方しかない日で差を作らない）
//  ・選んだ期間：それぞれの期間の、記録のある店×日すべて（長さが違ってもよい。合計と1日平均を分けて出す）
//  ・店：両方の店に記録がある日だけ
//  ・項目：同じ店×日で、項目だけを替える
//
// 比べる顔ぶれ（Pop。日付の相手のとき）：どの店×日で比べるかで、答えている問いが違う
//  ・取得実績（all）：それぞれの側の、記録のある店×日すべて。「取り込めた売上はどう変わったか」
//  ・共通店舗（st）：両方の側に記録のある店だけ。「同じ店の顔ぶれではどう変わったか」
//  ・共通店舗・対応日（pair）：同じ店で、対応する日（前週の同じ曜日など）の両方に記録がある組だけ。「店と日をそろえるとどう変わったか」
// 既定は、前日・前週・前の期間＝対応日、選んだ期間＝取得実績（今までと同じ）。表の指定の cpop で選ぶ（表・グラフで共通）
import type { Node } from './scope';
import type { Cond } from './cond';
import { coversOf, recDays } from './coverage';

export type Pop = 'all' | 'st' | 'pair';
export const POP_LABEL: Record<Pop, string> = { all: '記録すべて', st: '両方にある店だけ', pair: '店と日をそろえる' };
export const POP_Q: Record<Pop, string> = { all: '取り込めた売上はどう変わったか', st: '同じ店の顔ぶれではどう変わったか', pair: '店と日をそろえるとどう変わったか' };

export type Cmp =
  | { k: 'off' }
  | { k: 'rel'; mode: 'day' | 'wk' | 'prev' }
  | { k: 'dates'; period: string }
  | { k: 'store'; store: number }
  | { k: 'node'; node: Node };

/** 保存形（表の指定の cmp）⇔ 意味 */
export function parseCmp(s: string): Cmp {
  if (s === 'day' || s === 'wk' || s === 'prev') return { k: 'rel', mode: s };
  if (s.startsWith('p:')) return { k: 'dates', period: s.slice(2) };
  if (s.startsWith('st:')) return { k: 'store', store: Number(s.slice(3)) };
  if (s.startsWith('n:')) { const [l, id] = s.slice(2).split(':').map(Number); return { k: 'node', node: [l, id] }; }
  return { k: 'off' };
}
export function cmpKey(c: Cmp): string {
  return c.k === 'rel' ? c.mode : c.k === 'dates' ? 'p:' + c.period : c.k === 'store' ? 'st:' + c.store : c.k === 'node' ? `n:${c.node[0]}:${c.node[1]}` : 'off';
}

/** 並べる2つの側。cur＝基準（今見ているもの）、base＝並べる相手。店×日は SD で1つの数にした組 */
export type Sides = {
  cmp: Cmp;
  cur: number[]; base: number[];
  /** 項目（項目を並べるときだけ相手が違う） */ curNode: Node; baseNode: Node;
  /** 数えた日の数（店をまたいで同じ日は1日） */ curDays: number; baseDays: number;
  /** 組にできた日の数・組にしたかった日の数・すべての店×日が組になったか（相対・店のとき。ほかは null） */ pairs: { n: number; want: number; full: boolean; /** 今の側の記録のある店×日（組にしたかった数） */ have?: number } | null;
  /** 相手の日の表示 */ baseDates: number[];
  /** それぞれの側の暦の日（記録の無い日も入る）。日・週・月の枠はこれで決める（UI72-01） */ curYmds: string[]; baseYmds: string[];
  /** 相対の相手（前日・前週・前の期間）のずらす日数。相手の枠は、基準の枠の日をこの日数だけずらして作る（UI72b-01）。相対でなければ null */ shift: number | null;
  /** 長さの違う期間：差・増減率・時台ごとの棒と表を、どれも1日平均（記録のある日あたり）でそろえる（UI71-01） */ perDay: boolean;
  /** 相手が基準の内訳（全店と個店・部門とその中の商品など）。別々のものどうしではない（UI71-05） */ part: 'base-in-cur' | 'cur-in-base' | null;
  /** 比べる顔ぶれ（日付の相手のとき。店・項目を並べるときは null）。選べるもの（avail）と、選んだが使えなかった理由（fall） */
  pop: Pop | null; popAvail: Pop[]; popFall: string | null; /** 選んだ顔ぶれ（使えなければ pop と違う。UI76-05） */ popAsked: Pop | null;
  /**
   * 店の顔ぶれ（取得実績で数えた顔ぶれ）：両方にある店・今だけの店・相手だけの店。
   * used＝実際に比べた組に入った店、noPair＝両方にあるが対応する日が無く除いた店（対応日のとき。UI76-03）
   */
  popStores: { common: number[]; onlyCur: number[]; onlyBase: number[]; used: number[]; noPair: number[] } | null;
  /** 比べた店×日の数と、それぞれの側の記録のある店×日の数（両方の側。UI76-06） */ popCount: { curUsed: number; curAll: number; baseUsed: number; baseAll: number } | null;
  /** 日の対応（基準の暦の日 → 相手の暦の日）。対応日で比べるときだけ。日・週・月の相手の枠はこれで作る（UI76-02） */ dayMap: Map<string, string> | null;
  /** 対応させた日のうち、曜日が違う日の数（同じ日数でも販売の条件は同じとは限らない。UI76-04） */ wdDiff: number;
  /** それぞれの側の暦のうち、取り込んだ日の数（0 なら全日未取込。UI75b-07） */ curImp: number; baseImp: number;
};

/** 比べる顔ぶれの既定（相手の種類ごと）。今までの数え方と同じ */
// 比べるで変えるのは1つだけ。期間どうしでは店の顔ぶれもそろえる（片方にしか記録のない店で、店の数まで変わらないように）。店どうし・商品どうしは「記録すべて」
export const popDefault = (c: Cmp): Pop => (c.k === 'rel' ? 'pair' : c.k === 'dates' ? 'st' : 'all');


/**
 * 条件を、両方に共通・基準だけ・相手だけに分ける（UI71b-03）。
 *  ・店・日付・時間帯・除外：両方に共通（除外は、相手の項目そのものが外されていても、相手は数える）
 *  ・絞り込み（部門〜単品を選んで絞る）：「今見ているもの」を決める条件なので、基準だけに当てる。
 *    項目を並べるとき、相手にも当てると（みかんだけに絞ったまま りんご と並べるなど）、相手が 0 になる
 */
export function sideConds(c: Cmp, cond: Cond): { cur: Cond; base: Cond } {
  if (c.k !== 'node') return { cur: cond, base: cond };
  return { cur: cond, base: { ex: cond.ex, sel: cond.sel.map(() => []) } };
}

/**
 * 店の顔ぶれと取得日数：両方の側で、記録のある店・店ごとの日数が違うか（全店の数字は、記録のある店×日に左右される。UI71b-04・UI71c-04）。
 * same＝店がそろっている、sameDays＝店ごとの記録のある日の数（日数の割合）もそろっている
 */
export function storeMix(s: Sides): { cur: number; base: number; same: boolean; sameDays: boolean; uneven: string[] } {
  const cnt = (sds: number[]) => { const m = new Map<number, number>(); for (const x of sds) m.set(Math.floor(x / SD), (m.get(Math.floor(x / SD)) ?? 0) + 1); return m; };
  const a = cnt(s.cur), b = cnt(s.base);
  const same = a.size === b.size && [...a.keys()].every((x) => b.has(x));
  // 日数は、それぞれの側の日数に対する割合でくらべる（長さの違う期間でも、欠けた店がわかるように）
  const ra = (st: number) => (a.get(st) ?? 0) / Math.max(1, s.curDays), rb = (st: number) => (b.get(st) ?? 0) / Math.max(1, s.baseDays);
  const uneven = [...new Set([...a.keys(), ...b.keys()])].filter((st) => Math.abs(ra(st) - rb(st)) > 1e-9).sort((x, y) => x - y).map(String);
  return { cur: a.size, base: b.size, same, sameDays: same && !uneven.length, uneven };
}

/** 今の範囲（店・日・項目）と並べる相手から、2つの側を作る。並べないとき・相手が作れないときは null */
/** sel：基準の期間（正本）。暦（sel.calendar）と取得できた日（sel.dates）を、ここで推し直さない（UI72c-02） */
/** pop：比べる顔ぶれ（表の指定の cpop。無ければ相手の種類の既定） */
export function cmpSides(ds: Dataset, c: Cmp, sel: DateSelection, store: number, node: Node, pop?: Pop | null): Sides | null {
  const dates = sel.dates;
  // 取得できた日が無くても、指定した暦があれば両側を作る（相手の暦を消さない。今の側は空＝並べない、と画面が出す。UI75-09）
  if (c.k === 'off' || !sel.calendar.length) return null;
  const has = storeDays(ds);
  const stores = store >= 0 ? [store] : ds.stores.map((_, i) => i);
  const rec = (sts: number[], ds2: number[]) => sts.flatMap((s) => ds2.filter((d) => has.has(s * SD + d)).map((d) => s * SD + d));
  const curYmds = sel.calendar;
  // 1日平均の分母（記録のある日）は、表と同じ coverage.ts の recDays で数える（UI74-08）。
  // 数えるのは、その側の組（店×日）に入る日だけ（前日・前週なら組にできた日、店を並べるなら両方の店に記録がある日）
  const recOf = (sds: number[], st: number) => recDays(ds, st, new Set(sds.map((x) => x % SD)));
  const baseStore = c.k === 'store' ? c.store : store;
  type PopInfo = Pick<Sides, 'pop' | 'popAvail' | 'popFall' | 'popAsked' | 'popStores' | 'popCount' | 'dayMap' | 'wdDiff'>;
  const noPop: PopInfo = { pop: null, popAvail: [], popFall: null, popAsked: null, popStores: null, popCount: null, dayMap: null, wdDiff: 0 };
  // 取り込んだ日：その側の店（店を並べるなら相手の店）のファイルの取得範囲（coversOf の暦の はじめ〜おわり と店のコード）に入る暦の日。
  // データの日の番号は経由しない（全店に明細の無い日は ds.dates に無いことがある。それでも取り込んだ日。UI77-01・UI77b-01）
  const covs = coversOf(ds);
  const impOf = (ys: string[], sts: number[]) => { const codes = new Set(sts.map((x) => ds.stores[x])); return ys.filter((y) => covs.some((c) => codes.has(c.store) && y >= c.from && y <= c.to)).length; };
  const mk = (cur: number[], base: number[], baseNode: Node, pairs: Sides['pairs'], baseYmds: string[] = curYmds, shift: number | null = null, pi: PopInfo = noPop): Sides => ({
    curImp: impOf(curYmds, stores), baseImp: impOf(baseYmds, c.k === 'store' ? [c.store] : stores),
    cmp: c, cur, base, curNode: node, baseNode, curDays: recOf(cur, store), baseDays: recOf(base, baseStore), pairs, curYmds, baseYmds, shift,
    baseDates: [...new Set(base.map((x) => x % SD))].sort((a, b) => a - b),
    // 日数が違えば、上の数字・差は1日平均でそろえる（日付の相手で、対応日でそろえていないとき）
    perDay: pi.pop != null && pi.pop !== 'pair' && recOf(cur, store) !== recOf(base, baseStore) && recOf(cur, store) > 0 && recOf(base, baseStore) > 0,
    ...pi,
    part: c.k === 'store' ? (store < 0 ? 'base-in-cur' : null) : c.k === 'node' ? (covers(node, c.node) ? 'base-in-cur' : covers(c.node, node) ? 'cur-in-base' : null) : null,
  });
  // a が b を含むか（a が b より上の階層。同じものは含まない）
  const covers = (a: Node, b: Node) => {
    if (a[0] < 0) return b[0] >= 0;
    let x: Node = b;
    while (x[0] > a[0]) x = [x[0] - 1, ds.levels[x[0]][x[1]][1]];
    return x[0] === a[0] && x[1] === a[1] && !(b[0] === a[0] && b[1] === a[1]);
  };
  const idx = new Map(ds.dates.map((x, i) => [x.ymd, i]));
  /**
   * 日付の相手の共通の作り方：両側の暦（cy・by）と、対応する日（i 番目どうし。無ければ null）から、顔ぶれに合わせて組を作る
   */
  const byPop = (cy: string[], by: string[], map: ((y: string) => string | null) | null, shift: number | null): Sides => {
    const toIdx = (ys: string[]) => ys.map((y) => idx.get(y)).filter((i): i is number => i != null);
    const rawCur = rec(stores, toIdx(cy)), rawBase = rec(stores, toIdx(by));
    const sc = new Set(rawCur.map((x) => Math.floor(x / SD))), sb = new Set(rawBase.map((x) => Math.floor(x / SD)));
    const common = [...sc].filter((x) => sb.has(x)).sort((a, b) => a - b);
    const onlyCur = [...sc].filter((x) => !sb.has(x)).sort((a, b) => a - b), onlyBase = [...sb].filter((x) => !sc.has(x)).sort((a, b) => a - b);
    const avail: Pop[] = map ? ['all', 'st', 'pair'] : ['all', 'st'];
    const asked = pop ?? popDefault(c);
    // 対応日が作れない（長さの違う期間）ときは共通店舗にして、選んだ方式と実際の方式を両方出す（UI76-05）
    const use: Pop = avail.includes(asked) ? asked : 'st';
    const fall = use !== asked ? '長さの違う期間は日を1日ずつ対応させられないので、「両方にある店だけ」で比べています' : null;
    const storesOf = (sds: number[]) => [...new Set(sds.map((x) => Math.floor(x / SD)))].sort((a, b) => a - b);
    const out = (cur: number[], base: number[], pairs: Sides['pairs'], dayMap: Map<string, string> | null = null, wdDiff = 0) => {
      const used = storesOf(cur);
      const pi: PopInfo = {
        pop: use, popAvail: avail, popFall: fall, popAsked: asked,
        popStores: { common, onlyCur, onlyBase, used, noPair: use === 'pair' ? common.filter((x) => !used.includes(x)) : [] },
        popCount: { curUsed: cur.length, curAll: rawCur.length, baseUsed: base.length, baseAll: rawBase.length }, dayMap, wdDiff,
      };
      return mk(cur, base, node, pairs, by, shift, pi);
    };
    if (use === 'all') return out(rawCur, rawBase, null);
    const cs = new Set(common);
    if (use === 'st') return out(rawCur.filter((x) => cs.has(Math.floor(x / SD))), rawBase.filter((x) => cs.has(Math.floor(x / SD))), null);
    // 対応日：同じ店で、対応する日の両方に記録がある組だけ
    const cur: number[] = [], base: number[] = [], days = new Set<number>(), dayMap = new Map<string, string>();
    let wdDiff = 0;
    const wd = (y: string) => new Date(y + 'T00:00:00Z').getUTCDay();
    for (const y of cy) { const b = map!(y); if (b) { dayMap.set(y, b); if (wd(y) !== wd(b)) wdDiff++; } }
    for (const s of stores) for (const y of cy) {
      const i = idx.get(y);
      if (i == null || !has.has(s * SD + i)) continue;
      const by1 = dayMap.get(y), j = by1 == null ? undefined : idx.get(by1);
      if (j == null || !has.has(s * SD + j)) continue;
      cur.push(s * SD + i); base.push(s * SD + j); days.add(i);
    }
    // そろったか：両方の側の記録のある店×日がすべて組に入り、指定した暦の日がすべて組になったか（相手の側で除いた記録も見る。UI76-03）
    // そろえたい日数は指定した暦の日数（取得できた日の数で決めない。UI75-10）
    const full = cur.length === rawCur.length && base.length === rawBase.length && days.size === cy.length;
    return out(cur, base, { n: days.size, want: cy.length, full, have: rawCur.length }, dayMap, wdDiff);
  };
  if (c.k === 'rel') {
    // ずらす日数は暦の範囲で決め、組（店×日）と枠の両方に同じ日数を使う（前の期間＝暦の日数。データの欠けで変えない）
    const span = curYmds.length ? Math.round((Date.parse(curYmds[curYmds.length - 1]) - Date.parse(curYmds[0])) / 864e5) + 1 : 0;
    const sh = shiftOf(c.mode, span);
    return byPop(curYmds, curYmds.map((y) => addDays(y, -sh)), (y) => addDays(y, -sh), sh);
  }
  if (c.k === 'dates') {
    const other = selOfSpec(ds, { period: c.period, from: 0, to: 0 });
    // 対応日は、同じ日数の期間のときだけ（i 番目の日どうし）
    const pos = new Map(curYmds.map((y, i) => [y, i]));
    const map = other.calendar.length === curYmds.length ? (y: string) => other.calendar[pos.get(y)!] ?? null : null;
    return byPop(curYmds, other.calendar, map, null);
  }
  if (c.k === 'store') {
    if (c.store < 0 || c.store >= ds.stores.length) return null;
    // 両方に記録がある日だけ（基準が全店なら、どこかの店に記録がある日）
    const both = dates.filter((d) => has.has(c.store * SD + d) && stores.some((s) => has.has(s * SD + d)));
    return mk(rec(stores, both), rec([c.store], both), node, { n: both.length, want: sel.calendar.length, full: both.length === sel.calendar.length });
  }
  const sds = rec(stores, dates);
  return mk(sds, sds, c.node, null);
}

/** 並べる相手の名前（短く） */
export function cmpLabel(ds: Dataset, c: Cmp, nodeName: (n: Node) => string): string {
  if (c.k === 'off') return 'なし';
  if (c.k === 'rel') return CMP_LABEL[c.mode];
  if (c.k === 'dates') return periodLabel(ds, c.period);
  if (c.k === 'store') return (ds.stores[c.store] ?? '?') + '店';
  return nodeName(c.node);
}

/** 比べる顔ぶれの説明（表とグラフで同じ文）。どの店×日で比べているか */
export function popNote(ds: Dataset, s: Sides): string {
  if (!s.pop || !s.popStores || !s.popCount) return '';
  const nm = (xs: number[]) => xs.map((x) => ds.stores[x] + '店').join('・');
  const { common, onlyCur, onlyBase, used, noPair } = s.popStores, n = s.popCount;
  const out: string[] = [];
  if (s.popFall) out.push(s.popFall);
  if (s.pop === 'all') {
    out.push(`それぞれの側の、記録のある店×日すべて（今 ${common.length + onlyCur.length}店・相手 ${common.length + onlyBase.length}店）`);
    if (onlyCur.length || onlyBase.length) out.push(`店の顔ぶれが違います（${[onlyCur.length ? `今だけ：${nm(onlyCur)}` : '', onlyBase.length ? `相手だけ：${nm(onlyBase)}` : ''].filter(Boolean).join('・')}）。同じ店でそろえるなら「共通店舗」`);
  } else {
    // 両方の側に記録がある店（共通）と、実際に比べた店を分けて書く（UI76-03）
    const drop = [...onlyCur, ...onlyBase].sort((a, b) => a - b);
    out.push(`両方の側に記録がある店 ${common.length}店${common.length && common.length <= 6 ? `（${nm(common)}）` : ''}${drop.length ? `。${nm(drop)}は片方にしか記録が無いので除いています` : ''}`);
    if (s.pop === 'pair') {
      out.push(`対応する日の両方に記録がある組で比べた店 ${used.length}店${noPair.length ? `（対応する日が無く除いた店：${nm(noPair)}）` : ''}`);
      if (s.pairs) out.push(`対応した日 ${s.pairs.want}日のうち${s.pairs.n}日`);
    } else out.push('日は、それぞれの側の記録のある日すべて（対応させていません）');
  }
  // 比べた店×日の割合を両方の側で（UI76-06）
  out.push(`比べた店×日：今 ${n.curUsed}/${n.curAll}・相手 ${n.baseUsed}/${n.baseAll}${n.curAll - n.curUsed || n.baseAll - n.baseUsed ? `（今 ${n.curAll - n.curUsed}件・相手 ${n.baseAll - n.baseUsed}件の記録を除いています）` : ''}`);
  // 同じ日数でも、曜日が違う日を対応させていれば書く（前日は曜日がずれるのが当たり前なので書かない。UI76-04）
  if (s.pop === 'pair' && s.wdDiff && !(s.cmp.k === 'rel' && s.cmp.mode === 'day')) out.push(`曜日の違う日どうしを対応させています（${s.wdDiff}日）。同じ曜日で比べるなら「前週」を使ってください`);
  return out.join('。');
}

/** 店の顔ぶれ・取得日数が違うときの注意書き（表とグラフで同じ文） */
export function mixNote(ds: Dataset, m: ReturnType<typeof storeMix>): string {
  if (!m.same) return `記録のある店の顔ぶれが違います（今 ${m.cur}店・相手 ${m.base}店）。全店の数字は、記録のある店に左右されます。店をそろえるなら「共通店舗」を選ぶか、見出しで店を選んでください`;
  return `店はそろっていますが、記録のある日の割合が店によって違います（${m.uneven.map((x) => ds.stores[+x] + '店').join('・')}）。全店の数字は、その違いに左右されます`;
}
