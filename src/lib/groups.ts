// 同じ単品をまとめる：バーコード（商品コード）が違うだけの商品や、産地・規格ちがいを、分析では1つの単品として扱う。
//  ・まとめるのは人（候補は出すが、勝手にはまとめない）。名前は自由に付ける
//  ・まとめられるのは、同じクラスの中の商品どうし（商品は1つのクラスにぶら下がるため）
//  ・取り込んだデータそのもの（raw）は変えない。まとめの決まりは別に持ち、集計に入れる手前で商品の番号を付け替える。
//    だから、いつでも解ける（元の商品に戻る）。データを足したり入れ替えたりしても、コードと名前で当て直す
//  ・候補：同じ店・同じ日に、平均単価（金額÷数量。1円に丸める）が同じだった商品の組。あわせて、名前が同じでコードだけ違う組
import type { Dataset } from '../data/importer';

/** まとめの決まり（端末に保存する形） */
export type Group = {
  /** 付けた名前 */ name: string;
  /** クラス：部門・ライン・クラスのコードを / でつないだもの */ cls: string;
  /** まとめる商品：「コード|名前」 */ items: string[];
};

/** まとめたあとのデータに付ける目印（どの商品が、何をまとめたものか） */
export type GroupInfo = { /** まとめたあとの商品の番号 */ id: number; name: string; cls: string; /** 中の商品 [名前, コード]（今のデータにあるもの） */ members: [string, string][] };

/** まとめた商品のコードの欄に入れる文字（表では小さな印にする） */
export const GROUP_CODE = 'まとめ';

const LS = 'hourly-sales.groups', LS_NO = 'hourly-sales.groups.no';

export const clsKey = (ds: Dataset, c: number): string => {
  const [, l, cc] = ds.levels[2][c], [, d, lc] = ds.levels[1][l];
  return `${ds.levels[0][d][2]}/${lc}/${cc}`;
};
export const itemKey = (name: string, code: string) => `${code}|${name}`;

const isGroup = (x: unknown): x is Group => !!x && typeof x === 'object' && typeof (x as Group).name === 'string' && typeof (x as Group).cls === 'string'
  && Array.isArray((x as Group).items) && (x as Group).items.every((i) => typeof i === 'string');

export function loadGroups(): Group[] {
  try { const a = JSON.parse(localStorage.getItem(LS) || '[]'); return Array.isArray(a) ? a.filter(isGroup) : []; } catch { return []; }
}
export function saveGroups(gs: Group[]) { localStorage.setItem(LS, JSON.stringify(gs)); }
/** 「候補から外す」とした組 */
export function loadDismissed(): Set<string> {
  try { const a = JSON.parse(localStorage.getItem(LS_NO) || '[]'); return new Set(Array.isArray(a) ? a.filter((x) => typeof x === 'string') : []); } catch { return new Set(); }
}
export function saveDismissed(s: Set<string>) { try { localStorage.setItem(LS_NO, JSON.stringify([...s])); } catch { /* 保存できない環境では無視 */ } }

/**
 * まとめの決まりを当てたデータを作る（元の raw は変えない）。当たる決まりが無ければ raw をそのまま返す。
 * 商品の並び：まとめていない商品（元の順）→ まとめた商品。明細の商品の番号を付け替えるので、
 * 同じ店・日・時間帯に中の商品が2つ売れていれば、同じ番号の行が2つになる（集計は足すので、そのままでよい）
 */
export function applyGroups(raw: Dataset, groups: Group[]): Dataset {
  if (!groups.length) return raw;
  const L3 = raw.levels[3], ck = raw.levels[2].map((_, c) => clsKey(raw, c));
  const at = new Map<string, number>();
  L3.forEach(([n, c, code], i) => at.set(ck[c] + '||' + itemKey(n, code), i));
  const used = new Uint8Array(L3.length);
  const found: { g: Group; ids: number[] }[] = [];
  for (const g of groups) {
    const ids: number[] = [];
    for (const k of g.items) { const i = at.get(g.cls + '||' + k); if (i != null && !used[i]) { used[i] = 1; ids.push(i); } }
    if (ids.length) found.push({ g, ids });
  }
  if (!found.length) return raw;
  const to = new Int32Array(L3.length), l3: [string, number, string][] = [];
  L3.forEach((e, i) => { if (!used[i]) { to[i] = l3.length; l3.push(e); } });
  const info: GroupInfo[] = [];
  for (const { g, ids } of found) {
    const id = l3.length;
    l3.push([g.name, L3[ids[0]][1], GROUP_CODE]);
    for (const i of ids) to[i] = id;
    info.push({ id, name: g.name, cls: g.cls, members: ids.map((i) => [L3[i][0], L3[i][2]]) });
  }
  const src = raw.facts.item, item = new Int32Array(src.length);
  for (let k = 0; k < src.length; k++) item[k] = to[src[k]];
  return { ...raw, levels: [raw.levels[0], raw.levels[1], raw.levels[2], l3], facts: { ...raw.facts, item }, groups: info };
}

const same = (a: Group, cls: string, name: string) => a.cls === cls && a.name === name;

/**
 * 選んだ商品（まとめたあとのデータの番号）を、name という1つの単品にまとめる。
 * 選んだ中に、すでにまとめたものがあれば、その中身ごと新しいまとめに入れる（前のまとめは無くなる）。
 * まとめられないときは、理由の文を返す
 */
export function addGroup(groups: Group[], view: Dataset, ids: number[], name0: string): Group[] | string {
  const name = name0.trim();
  if (!name) return '名前を入れてください';
  const uniq = [...new Set(ids)].filter((i) => view.levels[3][i]);
  if (!uniq.length) return 'まとめる商品を選んでください';
  const cls = clsKey(view, view.levels[3][uniq[0]][1]);
  if (uniq.some((i) => clsKey(view, view.levels[3][i][1]) !== cls)) return 'まとめられるのは、同じクラスの中の商品どうしです';
  const gi = new Map((view.groups ?? []).map((g) => [g.id, g]));
  const items: string[] = [], gone: string[] = [];
  for (const i of uniq) {
    const g = gi.get(i);
    if (!g) { items.push(itemKey(view.levels[3][i][0], view.levels[3][i][2])); continue; }
    gone.push(g.name);
    // 保存してある決まりの中身をすべて引き継ぐ（今のデータに無い商品も）
    items.push(...(groups.find((x) => same(x, cls, g.name))?.items ?? g.members.map(([n, c]) => itemKey(n, c))));
  }
  const set = [...new Set(items)];
  if (set.length < 2) return '2つ以上の商品を選んでください';
  const rest = groups.filter((x) => !(x.cls === cls && gone.includes(x.name)));
  if (rest.some((x) => same(x, cls, name))) return `「${name}」は、このクラスの別のまとめで使っています`;
  if (view.levels[3].some(([n, c, code], i) => n === name && code !== GROUP_CODE && !uniq.includes(i) && clsKey(view, c) === cls)) return `「${name}」は、このクラスの別の商品の名前です`;
  return [...rest, { name, cls, items: set }];
}

/** まとめを解く（中の商品は、元の別々の商品に戻る） */
export const removeGroup = (groups: Group[], cls: string, name: string): Group[] => groups.filter((x) => !same(x, cls, name));

/** まとめから商品を1つ外す。残りが1つになったら、まとめそのものを解く */
export function removeMember(groups: Group[], cls: string, name: string, key: string): Group[] {
  return groups.flatMap((x) => {
    if (!same(x, cls, name)) return [x];
    const items = x.items.filter((k) => k !== key);
    return items.length >= 2 ? [{ ...x, items }] : [];
  });
}

/** まとめの名前を変える。変えられないときは、理由の文を返す */
export function renameGroup(groups: Group[], cls: string, name: string, to0: string): Group[] | string {
  const to = to0.trim();
  if (!to) return '名前を入れてください';
  if (to === name) return groups;
  if (groups.some((x) => same(x, cls, to))) return `「${to}」は、このクラスの別のまとめで使っています`;
  return groups.map((x) => (same(x, cls, name) ? { ...x, name: to } : x));
}

/**
 * 候補のもと：同じクラス・同じ店・同じ日に売れた商品の組ごとに、
 * 平均単価（金額÷数量を1円に丸める）が同じだった日の数 n、両方が売れた日の数 both、同じだったときの単価 up
 */
export const candSql = (): string => `
WITH p AS (SELECT store, d, cls, item, sum(q)::DOUBLE AS q, sum(a)::DOUBLE AS a FROM facts GROUP BY 1, 2, 3, 4 HAVING sum(q) > 0 AND sum(a) > 0),
u AS (SELECT store, d, cls, item, round(a / q) AS up FROM p)
SELECT x.item AS i, y.item AS j, (count(*) FILTER (WHERE x.up = y.up))::INTEGER AS n, count(*)::INTEGER AS both,
  (max(CASE WHEN x.up = y.up THEN x.up END))::DOUBLE AS up
FROM u x JOIN u y ON x.store = y.store AND x.d = y.d AND x.cls = y.cls AND x.item < y.item
GROUP BY 1, 2 HAVING count(*) FILTER (WHERE x.up = y.up) > 0`;

export type Cand = {
  /** 「候補から外す」の目印 */ key: string; cls: number;
  /** 中の商品（売上の多い順） */ items: { id: number; name: string; code: string; amt: number; group: boolean }[];
  /** 同じ単価だった日の数（組の中でいちばん多いもの）と、そのときの単価 */ days: number; up: number | null;
  /** 名前が同じでコードだけ違う商品がある */ sameName: boolean;
};

const normName = (s: string) => s.normalize('NFKC').replace(/\s+/g, '');

/**
 * 候補を組み立てる。組にするのは：
 *  ・同じ単価だった日が、両方が売れた日の半分以上ある商品どうし（たまたま1日だけ同じ、を外す）
 *  ・名前が同じ（全角半角・空白のちがいは見ない）で、コードだけ違う商品どうし
 * つながったものを1つの候補にする。並びは、名前が同じもの → 同じ単価だった日の多いもの → 売上の多いもの
 */
export function candidates(pairs: Record<string, unknown>[], ds: Dataset, amt: ArrayLike<number>, dismissed: Set<string> = new Set()): Cand[] {
  const L3 = ds.levels[3], par = new Map<number, number>();
  const find = (x: number): number => { let r = x; while (par.has(r) && par.get(r) !== r) r = par.get(r)!; par.set(x, r); return r; };
  const join = (a: number, b: number) => { if (!par.has(a)) par.set(a, a); if (!par.has(b)) par.set(b, b); const ra = find(a), rb = find(b); if (ra !== rb) par.set(ra, rb); };
  const best = new Map<number, { n: number; up: number | null }>();
  const note = (i: number, n: number, up: number | null) => { const b = best.get(i); if (!b || n > b.n) best.set(i, { n, up }); };
  for (const r of pairs) {
    const i = Number(r.i), j = Number(r.j), n = Number(r.n), both = Number(r.both);
    if (!L3[i] || !L3[j] || L3[i][1] !== L3[j][1] || !(n > 0) || n * 2 < both) continue;
    join(i, j);
    const up = r.up == null ? null : Number(r.up);
    note(i, n, up); note(j, n, up);
  }
  const named = new Map<string, number>(), sameSet = new Set<number>();
  L3.forEach(([n, c], i) => {
    if (!(amt[i] > 0)) return; // 売上の無い商品は候補にしない
    const k = c + '|' + normName(n), o = named.get(k);
    if (o == null) named.set(k, i); else { join(o, i); sameSet.add(o); sameSet.add(i); }
  });
  const by = new Map<number, number[]>();
  for (const i of par.keys()) { const r = find(i); let a = by.get(r); if (!a) by.set(r, (a = [])); a.push(i); }
  const gids = new Set((ds.groups ?? []).map((g) => g.id));
  const out: Cand[] = [];
  for (const ids of by.values()) {
    if (ids.length < 2) continue;
    ids.sort((a, b) => (amt[b] || 0) - (amt[a] || 0));
    const key = clsKey(ds, L3[ids[0]][1]) + '||' + ids.map((i) => itemKey(L3[i][0], L3[i][2])).sort().join('\n');
    if (dismissed.has(key)) continue;
    let days = 0, up: number | null = null;
    for (const i of ids) { const b = best.get(i); if (b && b.n > days) { days = b.n; up = b.up; } }
    out.push({ key, cls: L3[ids[0]][1], days, up, sameName: ids.some((i) => sameSet.has(i)),
      items: ids.map((i) => ({ id: i, name: L3[i][0], code: L3[i][2], amt: amt[i] || 0, group: gids.has(i) })) });
  }
  const total = (c: Cand) => c.items.reduce((a, x) => a + x.amt, 0);
  return out.sort((a, b) => Number(b.sameName) - Number(a.sameName) || b.days - a.days || total(b) - total(a));
}
