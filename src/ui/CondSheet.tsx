// 条件シート：部門・ライン・クラス・商品を段ごとに選び（複数可）、表の行にする階層を選ぶ（d3 i-Basic の条件の選び方を参考に）
import { useMemo, useRef, useState, useEffect } from 'react';
import { useTarget } from './target';
import { useApp, rowLevel, LV } from '../state/store';
import { normChoice, choiceOf, type Sel } from '../lib/cond';
import { levelAmounts, norm } from '../lib/search';
import { money } from '../lib/fmt';
import { Shell } from './Shell';
import { changeView } from './toast';
import type { Dataset } from '../data/importer';

/** 上の段で選んだものの下にある候補（上の段が「すべて」なら、さらに上の段で絞る） */
export function candidates(ds: Dataset, ch: Sel, l: number): number[] {
  const ups: [number, Set<number>][] = [];
  for (let k = 0; k < l; k++) if (ch[k]?.length) ups.push([k, new Set(ch[k])]);
  return ds.levels[l].map((_, i) => i).filter((i) => ups.every(([k, s]) => {
    let x = i;
    for (let m = l; m > k; m--) x = ds.levels[m][x][1];
    return s.has(x);
  }));
}

/** 段を変えたら、その下の段は候補にあるものだけ残す */
function prune(ds: Dataset, ch: Sel, from: number): Sel {
  const out = ch.map((x) => [...x]);
  for (let l = from + 1; l < 4; l++) { const ok = new Set(candidates(ds, out, l)); out[l] = out[l].filter((i) => ok.has(i)); }
  return out;
}

const summary = (ds: Dataset, ids: number[], l: number) =>
  !ids.length ? 'すべて' : ids.length <= 2 ? ids.map((id) => ds.levels[l][id][0]).join('・') : `${ds.levels[l][ids[0]][0]} ほか${ids.length - 1}件`;

export function CondSheet({ onClose }: { onClose: () => void }) {
  const ds = useApp((s) => s.ds)!;
  const tg = useTarget();
  const { v, set } = tg;
  const page = tg.what === 'page'; // 開いている画面（グラフと内訳など）の範囲を選んでいる
  const [ch, setCh] = useState<Sel>(() => choiceOf(v.path, v.sel));
  const [row, setRow] = useState(() => rowLevel(v));
  const [pick, setPick] = useState<number | null>(null);
  const res0 = useMemo(() => normChoice(ds, ch, row), [ds, ch, row]);
  const res = res0;
  const minRow = res.path.length;
  const rowNow = Math.max(row, minRow);
  // × で閉じると決めたことにする（ほかの選択の画面と同じ。間違えても「元に戻す」で戻せる）
  const decide = (res = res0) => {
    onClose();
    const same = JSON.stringify([res.path, res.sel, res.flat]) === JSON.stringify([v.path, v.sel, v.flat != null && v.flat > v.path.length ? v.flat : null]);
    if (same) return;
    const rowNow = Math.max(row, res.path.length);
    const rc = choiceOf(res.path, res.sel);
    const t = [0, 1, 2, 3].map((l) => rc[l].length ? `${LV[l]}${rc[l].length > 1 ? rc[l].length + '件' : ''}` : '').filter(Boolean);
    // 開いている画面の範囲を選ぶときは、項目だけ（表の行の階層は変えない）
    if (page) { changeView(`${res.path.length || res.sel[3].length ? [...res.path.map((id, l) => ds.levels[l][id][0]), ...res.sel[3].map((id) => ds.levels[3][id][0])].pop() : '全部門'}にしました`, () => set({ path: res.path, sel: res.sel }), tg); return; }
    changeView(`${t.length ? t.join('・') + 'を選び、' : 'すべての項目で、'}${LV[rowNow]}を行にしました`, () => set({ path: res.path, sel: res.sel, flat: res.flat }), tg);
  };
  const withPick = (ids: number[]) => prune(ds, ch.map((x, k) => (k === pick ? ids : x)), pick!);
  // 段の候補：‹ で選んだものを持って条件に戻る。× は選んだものを持って条件ごと決める
  if (pick != null) return <Picker l={pick} ch={ch} single={tg.what === 'page'} onBack={(ids) => { setCh(withPick(ids)); setPick(null); }}
    onClose={(ids) => decide(normChoice(ds, withPick(ids), row))} />;
  return (
    <Shell titleId="cdt" title={<h2 id="cdt">条件</h2>} sub={tg.what === 'page' ? '開いている画面の項目を、段ごとに1つずつ選ぶ。閉じると画面に反映' : '段ごとに選ぶ（複数可）・左の丸で表の行にする階層。閉じると表に反映'} onClose={() => decide()}>
      <div className="cndtop"><span>{!page && <><b>行：{LV[rowNow]}</b>　</>}{[0, 1, 2, 3].filter((l) => ch[l].length).map((l) => summary(ds, ch[l], l)).join(' › ') || '全部門'}</span>
        <button className="link" onClick={() => { setCh([[], [], [], []]); setRow(0); }}>すべてに戻す</button></div>
      <ul className="cndl" role="list">
        {[0, 1, 2, 3].map((l) => {
          const dis = l < minRow;
          return (
            <li key={l} className={rowNow === l && !page ? 'on' : ''}>
              {/* 行にする階層の丸は表のためのもの。開いている画面の範囲を選ぶときは出さない */}
              {!page && <button className="cndr" role="radio" aria-checked={rowNow === l} disabled={dis} aria-label={`${LV[l]}を表の行にする`}
                title={dis ? '1つだけ選んだ段より上は行にできません' : undefined} onClick={() => setRow(l)}><i /></button>}
              <span className="cndn">{LV[l]}</span>
              <button className="cndv" onClick={() => setPick(l)} aria-label={`${LV[l]}を選ぶ（いま：${summary(ds, ch[l], l)}）`}>
                <span>{summary(ds, ch[l], l)}</span><i aria-hidden="true">›</i>
              </button>
            </li>
          );
        })}
      </ul>
      <p className="mut cndh">{page ? '上の段を選ぶと、下の段の候補はその中だけになります。下の段まで選ぶほど、細かい項目の画面になります。' : <>1つだけ選んだ段は、その中へ入ったのと同じです（上の1行に出ます）。複数選ぶと、その項目だけを集計します。行にできるのは、1つだけ選んだ段より下の階層です。</>}</p>
    </Shell>
  );
}

const MAXN = 200;

/** single：1つだけ選ぶ（グラフと内訳などの画面の範囲を選ぶとき。画面は1つの項目を見るので） */
function Picker({ l, ch, single, onBack, onClose }: { l: number; ch: Sel; single?: boolean; onBack: (ids: number[]) => void; onClose: (ids: number[]) => void }) {
  const ds = useApp((s) => s.ds)!;
  const unit = useApp((s) => s.v.unit);
  const amts = useMemo(() => levelAmounts(ds), [ds]);
  const all = useMemo(() => candidates(ds, ch, l).sort((a, b) => amts[l][b] - amts[l][a]), [ds, ch, l, amts]);
  const [on, setOn] = useState(() => new Set(ch[l]));
  const [q, setQ] = useState('');
  const inp = useRef<HTMLInputElement>(null);
  useEffect(() => { if (all.length > 12) { const t = setTimeout(() => inp.current?.focus(), 0); return () => clearTimeout(t); } }, [all.length]);
  const ws = q.split(/[\s　]+/).map(norm).filter(Boolean);
  const shown = ws.length ? all.filter((i) => { const n = norm(ds.levels[l][i][0]), c = ds.levels[l][i][2]; return ws.every((w) => n.includes(w) || c.startsWith(w)); }) : all;
  const up = (i: number) => { const p = ds.levels[l][i][1]; return l > 0 && !ch[l - 1].length ? ds.levels[l - 1][p][0] : ''; };
  const toggle = (i: number) => setOn((s) => { if (single) return s.has(i) ? new Set() : new Set([i]); const n = new Set(s); if (n.has(i)) n.delete(i); else n.add(i); return n; });
  return (
    <Shell titleId="cdp" title={<h2 id="cdp">{LV[l]}を選ぶ</h2>} sub={`${all.length}件・よく売れている順（データ全体の金額）`} onClose={() => onClose([...on])} onBack={() => onBack([...on])}>
      <div className="cndtop"><span><b>{on.size ? `${on.size}件を選択` : 'すべて（選ばない）'}</b>　‹ で条件に戻る</span>
        {on.size > 0 && <button className="link" onClick={() => setOn(new Set())}>選択を外す</button>}</div>
      {all.length > 12 && <div className="srq"><input ref={inp} type="text" placeholder="名前かコードで絞る" aria-label={`${LV[l]}を名前かコードで絞る`} value={q} onChange={(e) => setQ(e.target.value)} />
        {q && <button className="ib" aria-label="言葉を消す" onClick={() => setQ('')}>×</button>}</div>}
      {!single && ws.length > 0 && shown.length > 0 && <div className="cndbulk"><button className="link" onClick={() => setOn((s) => new Set([...s, ...shown]))}>表示中の{shown.length}件をすべて選ぶ</button></div>}
      <ul className="srl cndpl">
        {shown.slice(0, MAXN).map((i) => (
          <li key={i}><button role="checkbox" aria-checked={on.has(i)} onClick={() => toggle(i)}>
            <span className="cndck" aria-hidden="true">{on.has(i) ? '✓' : ''}</span>
            <b>{ds.levels[l][i][0]}</b><em>{money(amts[l][i], unit)}</em>
            {up(i) && <small>{up(i)}</small>}
          </button></li>
        ))}
      </ul>
      {shown.length > MAXN && <p className="mut srn">ほか{shown.length - MAXN}件。言葉で絞ってください</p>}
      {!shown.length && <p className="mut srn">当てはまるものがありません</p>}
    </Shell>
  );
}
