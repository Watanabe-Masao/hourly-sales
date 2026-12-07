// 同じ単品をまとめる：決まりの当て方（元のデータは変えない・合計は変わらない）、まとめ方の決まり、候補（同じ日に同じ平均単価）
import { beforeAll, describe, expect, it } from 'vitest';
import { DuckDBInstance, type DuckDBConnection } from '@duckdb/node-api';
import { appendDataset, buildDataset, type Dataset } from '../data/importer';
import type { Rec } from '../data/csv';
import { GROUP_CODE, addGroup, applyGroups, candSql, candidates, removeGroup, removeMember, renameGroup, type Group } from '../lib/groups';
import { levelAmounts } from '../lib/search';

// 1つのクラス（しめじ）に商品4つ、別のクラス（舞茸）に1つ。[数量, 金額]
const rec = (store: string, ymd: string, cls: string, code: string, name: string, q: number, a: number): Rec => ({
  store, ymd, label: ymd.slice(5), dept: ['62', '野菜'], line: ['626', '菌茸'], cls: [cls, cls === '626030' ? 'しめじ' : '舞茸'], item: [code, name],
  hours: [{ h: 10, q, a, d: 0 }],
});
const recs: Rec[] = [
  // ぶなしめじ：コードが2つ。どちらも 1/1・1/2 に 1個168円
  rec('01', '2026-01-01', '626030', '111', 'ぶなしめじ', 10, 1680), rec('01', '2026-01-01', '626030', '222', 'ぶなしめじ', 2, 336),
  rec('01', '2026-01-02', '626030', '111', 'ぶなしめじ', 5, 840), rec('01', '2026-01-02', '626030', '222', 'ぶなしめじ', 1, 168),
  // 黒潮町ぶなしめじ：1/1 は 168円（同じ）、1/2 は 198円（ちがう）→ 2日のうち1日
  rec('01', '2026-01-01', '626030', '333', '黒潮町ぶなしめじ', 3, 504), rec('01', '2026-01-02', '626030', '333', '黒潮町ぶなしめじ', 3, 594),
  // カットぶなしめじ：ずっと 98円（どれとも同じにならない）
  rec('01', '2026-01-01', '626030', '444', 'カットぶなしめじ', 4, 392), rec('01', '2026-01-02', '626030', '444', 'カットぶなしめじ', 4, 392),
  // 別のクラスの舞茸：168円でも、クラスが違えば候補にしない
  rec('01', '2026-01-01', '626050', '555', '舞茸', 1, 168), rec('01', '2026-01-02', '626050', '555', '舞茸', 1, 168),
];
const raw: Dataset = buildDataset(recs, ['t.csv']);
const item = (ds: Dataset, code: string, name?: string) => ds.levels[3].findIndex((x) => x[2] === code && (name == null || x[0] === name));
const CLS = '62/626/626030';
const G: Group[] = [{ name: 'ぶなしめじ（まとめ）', cls: CLS, items: ['111|ぶなしめじ', '222|ぶなしめじ'] }];
const sum = (ds: Dataset, id: number) => { let q = 0, a = 0; ds.facts.item.forEach((x, k) => { if (x === id) { q += ds.facts.q[k]; a += ds.facts.a[k]; } }); return [q, a]; };

describe('まとめの決まりを当てる', () => {
  it('決まりが無い・当たらないときは、元のデータをそのまま返す', () => {
    expect(applyGroups(raw, [])).toBe(raw);
    expect(applyGroups(raw, [{ name: 'x', cls: CLS, items: ['999|無い商品'] }])).toBe(raw);
    expect(applyGroups(raw, [{ name: 'x', cls: '62/626/626050', items: ['111|ぶなしめじ'] }])).toBe(raw); // クラスが違えば当てない
  });

  it('中の商品が1つの単品になる。合計は変わらず、元のデータも変わらない', () => {
    const before = [...raw.facts.item], n = raw.levels[3].length;
    const v = applyGroups(raw, G);
    expect(v.levels[3].length).toBe(n - 1); // 2つが1つに
    const g = v.groups![0];
    expect(v.levels[3][g.id]).toEqual(['ぶなしめじ（まとめ）', raw.levels[3][item(raw, '111')][1], GROUP_CODE]);
    expect(g.members).toEqual([['ぶなしめじ', '111'], ['ぶなしめじ', '222']]);
    expect(sum(v, g.id)).toEqual([18, 3024]); // 10+2+5+1 個、1680+336+840+168 円
    expect(item(v, '111')).toBe(-1); // 中の商品は、単品の並びから消える
    expect(sum(v, item(v, '333'))).toEqual(sum(raw, item(raw, '333'))); // ほかの商品はそのまま
    expect(v.facts.a.reduce((x, y) => x + y, 0)).toBe(raw.facts.a.reduce((x, y) => x + y, 0));
    expect([...raw.facts.item]).toEqual(before);
    expect(raw.levels[3].length).toBe(n);
    expect(raw.groups).toBeUndefined();
  });

  it('データを足しても、コードと名前で当て直す（今のデータに無い商品の決まりは、そのまま持っておく）', () => {
    const g2: Group[] = [{ ...G[0], items: [...G[0].items, '777|ぶなしめじ'] }];
    expect(applyGroups(raw, g2).groups![0].members.length).toBe(2);
    const more = appendDataset(raw, [rec('01', '2026-01-03', '626030', '777', 'ぶなしめじ', 7, 1176)], ['u.csv']);
    const v = applyGroups(more, g2);
    expect(v.groups![0].members.map((m) => m[1]).sort()).toEqual(['111', '222', '777']);
    expect(sum(v, v.groups![0].id)[0]).toBe(25);
  });

  it('1つの商品が2つの決まりに入っていたら、先の決まりを使う', () => {
    const v = applyGroups(raw, [...G, { name: '別', cls: CLS, items: ['222|ぶなしめじ', '333|黒潮町ぶなしめじ'] }]);
    expect(v.groups!.map((g) => g.members.map((m) => m[1]))).toEqual([['111', '222'], ['333']]);
  });
});

describe('まとめる・解く・名前を変える', () => {
  it('選んだ商品を、付けた名前でまとめる', () => {
    const r = addGroup([], raw, [item(raw, '111'), item(raw, '333')], '　ぶなしめじ レギュラー ');
    expect(r).toEqual([{ name: 'ぶなしめじ レギュラー', cls: CLS, items: ['111|ぶなしめじ', '333|黒潮町ぶなしめじ'] }]);
  });
  it('まとめられないとき：名前が空・1つだけ・クラスが違う・名前がほかと重なる', () => {
    expect(addGroup([], raw, [item(raw, '111'), item(raw, '222')], ' ')).toBe('名前を入れてください');
    expect(addGroup([], raw, [item(raw, '111')], 'a')).toBe('2つ以上の商品を選んでください');
    expect(addGroup([], raw, [item(raw, '111'), item(raw, '555')], 'a')).toMatch(/同じクラス/);
    expect(addGroup([], raw, [item(raw, '111'), item(raw, '222')], 'カットぶなしめじ')).toMatch(/別の商品の名前/);
    expect(addGroup([], raw, [item(raw, '111'), item(raw, '222')], 'ぶなしめじ')).toHaveLength(1); // 選んだ商品の名前は使える
  });
  it('すでにまとめたものに商品を足すと、前のまとめの中身ごと新しいまとめになる', () => {
    const v = applyGroups(raw, G);
    const r = addGroup(G, v, [v.groups![0].id, item(v, '333')], 'ぶなしめじ') as Group[];
    expect(r).toEqual([{ name: 'ぶなしめじ', cls: CLS, items: ['111|ぶなしめじ', '222|ぶなしめじ', '333|黒潮町ぶなしめじ'] }]);
  });
  it('解く・1つ外す（残りが1つなら解く）・名前を変える', () => {
    expect(removeGroup(G, CLS, G[0].name)).toEqual([]);
    expect(removeMember(G, CLS, G[0].name, '222|ぶなしめじ')).toEqual([]);
    const g3: Group[] = [{ ...G[0], items: [...G[0].items, '333|黒潮町ぶなしめじ'] }];
    expect((removeMember(g3, CLS, G[0].name, '222|ぶなしめじ') as Group[])[0].items).toEqual(['111|ぶなしめじ', '333|黒潮町ぶなしめじ']);
    expect((renameGroup(G, CLS, G[0].name, 'しめじ') as Group[])[0].name).toBe('しめじ');
    expect(renameGroup(G, CLS, G[0].name, '')).toBe('名前を入れてください');
  });
});

describe('候補：同じ日に、平均単価が同じ', () => {
  let c: DuckDBConnection;
  const q = async (sql: string) => (await c.runAndReadAll(sql)).getRowObjectsJS().map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === 'bigint' ? Number(v) : v])));
  const load = async (ds: Dataset) => {
    const f = ds.facts;
    await c.run('CREATE OR REPLACE TABLE facts (store SMALLINT, d SMALLINT, dept INTEGER, line INTEGER, cls INTEGER, item INTEGER, h TINYINT, q INTEGER, a DOUBLE, disc DOUBLE, disc_ex DOUBLE)');
    await c.run(`INSERT INTO facts VALUES ${[...f.a].map((_, i) => `(${f.store[i]},${f.d[i]},${f.dept[i]},${f.line[i]},${f.cls[i]},${f.item[i]},${f.h[i]},${f.q[i]},${f.a[i]},${f.disc[i]},${f.discEx[i]})`).join(',')}`);
  };
  beforeAll(async () => { c = await (await DuckDBInstance.create(':memory:')).connect(); });

  it('同じ単価だった日の数と、両方が売れた日の数を数える（クラスが違えば組にしない）', async () => {
    await load(raw);
    const rows = await q(candSql());
    const pair = (a: string, b: string) => rows.find((r) => [r.i, r.j].sort().join() === [item(raw, a), item(raw, b)].sort().join());
    expect(pair('111', '222')).toMatchObject({ n: 2, both: 2, up: 168 });
    expect(pair('111', '333')).toMatchObject({ n: 1, both: 2, up: 168 });
    expect(pair('111', '444')).toBeUndefined(); // 98円とは同じにならない
    expect(pair('111', '555')).toBeUndefined(); // 別のクラス
  });

  it('つながった商品を1つの候補にする。まとめたあとは、まとめた単品として数える', async () => {
    await load(raw);
    const cs = candidates(await q(candSql()), raw, levelAmounts(raw)[3]);
    expect(cs).toHaveLength(1);
    expect(cs[0].items.map((x) => x.code)).toEqual(['111', '333', '222']); // 売上の多い順
    expect(cs[0]).toMatchObject({ days: 2, up: 168, sameName: true });
    expect(candidates(await q(candSql()), raw, levelAmounts(raw)[3], new Set([cs[0].key]))).toEqual([]); // 「候補から外す」

    const v = applyGroups(raw, G);
    await load(v);
    const c2 = candidates(await q(candSql()), v, levelAmounts(v)[3]);
    expect(c2).toHaveLength(1);
    expect(c2[0].items.map((x) => [x.name, x.group])).toEqual([['ぶなしめじ（まとめ）', true], ['黒潮町ぶなしめじ', false]]);
  });

  it('同じ単価の日が、両方が売れた日の半分に満たない組は、候補にしない', () => {
    const rows = [{ i: item(raw, '333'), j: item(raw, '444'), n: 1, both: 3, up: 98 }];
    expect(candidates(rows, raw, levelAmounts(raw)[3]).some((x) => x.items.some((y) => y.code === '444'))).toBe(false);
  });
});
