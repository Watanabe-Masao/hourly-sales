// 最終販売を調べる：店・日・商品を選ぶと、「商品の最終販売」と「店全体の最終販売」を並べ、時台ごとの販売数を根拠として見せる
//  ・最終販売＝その日に売れた最後の時台。営業時間や在庫を取り込んでいないので、欠品・閉店とは呼ばない
//  ・「販売記録なし」（店の販売はあったが、この商品は売れていない）と「不明」（この店・日のデータが無い）を分ける
import { useEffect, useMemo, useRef, useState } from 'react';
import { useSql } from '../data/useSql';
import { useApp } from '../state/store';
import { hn } from '../lib/period';
import { inList, LCOL } from '../lib/sql';
import { LV } from '../state/store';
import { levelAmounts, norm } from '../lib/search';
import { money } from '../lib/fmt';
import { Shell } from './Shell';
import { tapRow } from './a11y';
import { closeSql } from '../lib/stockout';
import { SoTrend, useItemTrend } from './SoTrend';
import { trendDates } from '../lib/stockout';
import { SqlNote } from './SqlNote';

export type LsVal = { kind: 'h'; h: number } | { kind: 'none' } | { kind: 'unknown' };

/** 時台ごとの販売数から最終販売を決める。店の記録が無ければ「不明」、店はあって商品が無ければ「販売記録なし」 */
export function lastSale(item: Map<number, number>, store: Map<number, number>): { item: LsVal; store: LsVal } {
  const last = (m: Map<number, number>) => { let h = -1; for (const [x, q] of m) if (q > 0 && x > h) h = x; return h; };
  const s = last(store);
  if (s < 0) return { item: { kind: 'unknown' }, store: { kind: 'unknown' } };
  const i = last(item);
  return { item: i < 0 ? { kind: 'none' } : { kind: 'h', h: i }, store: { kind: 'h', h: s } };
}

export const lsText = (x: LsVal) => (x.kind === 'h' ? `最終販売 ${hn(x.h)}` : x.kind === 'none' ? '販売記録なし' : 'データが無く不明');

export function LastSale({ st, d, pd, it, mode, onMode, onPick, onItem, onDay, onStockout }: {
  st: number; d: number; pd: number[]; it: number | null; mode: 'g' | 't'; onMode: (m: 'g' | 't') => void; onPick: (it: number, d: number) => void;
  onItem: (i: number) => void; onDay: (d: number) => void; onStockout: () => void;
}) {
  const ds = useApp((s) => s.ds)!;
  const [srch, setSrch] = useState(false);
  const tds = useMemo(() => trendDates(pd, d, ds.dates.length), [pd, d, ds]);
  // 同じクラスの商品（よく売れている順）。‹ › で商品だけ替える
  const amts = useMemo(() => levelAmounts(ds), [ds]);
  const sib = useMemo(() => {
    if (it == null) return { ids: [] as number[], i: -1 };
    const c = ds.levels[3][it][1];
    const ids = ds.levels[3].map((_, i) => i).filter((i) => ds.levels[3][i][1] === c).sort((a, b) => amts[3][b] - amts[3][a]);
    return { ids, i: ids.indexOf(it) };
  }, [ds, it, amts]);
  const trend = useItemTrend(st, it, tds);
  const q = useSql(it != null ? [
    `SELECT h AS x, sum(q)::DOUBLE AS q FROM facts WHERE store = ${st | 0} AND d = ${d | 0} AND item = ${it | 0} GROUP BY 1`,
    `SELECT h AS x, sum(q)::DOUBLE AS q FROM facts WHERE store = ${st | 0} AND d IN ${inList([d])} GROUP BY 1`,
  ] : null, ([a, b]) => ({
    item: new Map(a.map((r) => [Number(r.x), Number(r.q)])),
    store: new Map(b.map((r) => [Number(r.x), Number(r.q)])),
  }));
  const res = useMemo(() => (q.data ? lastSale(q.data.item, q.data.store) : null), [q.data]);
  const mi = Math.max(1, ...(q.data ? [...q.data.item.values()] : [1])), ms = Math.max(1, ...(q.data ? [...q.data.store.values()] : [1]));
  const gap = res && res.item.kind === 'h' && res.store.kind === 'h' ? res.store.h - res.item.h : null;
  return (
    <div className="ls">
      {/* 商品だけ変える：同じクラスの前後の商品へ ‹ ›。名前をタップでたどって選ぶ。グラフと日はそのまま */}
      <div className="lsrow">
        <button className="ib" aria-label="同じクラスの前の商品" disabled={sib.i <= 0} onClick={() => onItem(sib.ids[sib.i - 1])}>‹</button>
        <button className="lsit" onClick={() => setSrch(true)} aria-label={`商品を選ぶ（いま：${it != null ? ds.levels[3][it][0] : 'なし'}）`}>
          <small>商品{sib.i >= 0 ? ` ${sib.i + 1}/${sib.ids.length}` : ''}</small><b>{it != null ? ds.levels[3][it][0] : '商品を選んでください'}</b><i aria-hidden="true">▾</i>
        </button>
        <button className="ib" aria-label="同じクラスの次の商品" disabled={sib.i < 0 || sib.i >= sib.ids.length - 1} onClick={() => onItem(sib.ids[sib.i + 1])}>›</button>
      </div>
      <div className="seg lsmode" role="radiogroup" aria-label="見せ方">
        <button role="radio" aria-checked={mode === 'g'} aria-pressed={mode === 'g'} onClick={() => onMode('g')}>1商品（グラフと根拠）</button>
        <button role="radio" aria-checked={mode === 't'} aria-pressed={mode === 't'} onClick={() => onMode('t')}>クラスの一覧（商品×日）</button>
      </div>
      {mode === 't' && it != null && <LsMatrix st={st} d={d} pd={pd} ids={sib.ids} it={it} onPick={onPick} />}
      {srch && <ItemPicker st={st} d={d} it={it} onClose={() => setSrch(false)} onPick={(id) => { setSrch(false); onItem(id); }} />}
      {it != null && mode === 'g' && <>
        {/* 上：日ごとの最終販売（商品と店全体）。日をタップすると、下にその日の時台ごとの根拠 */}
        <SqlNote q={trend} what="日別推移の集計" />
        {trend.data && <SoTrend key={it + ':' + st} ds={ds} name={ds.levels[3][it][0]} store={ds.stores[st]} pts={trend.data} sel={d} onPick={onDay} />}
        <h4 className="soh4 lsdh">{ds.dates[d].label} の最終販売と根拠<small>日だけ変えるときは、グラフの下の ‹ › かグラフをタップ</small></h4>
        <SqlNote q={q} what="最終販売の集計" />
        {res && (
          <div className="lscard" aria-live="polite">
            <p><span>商品</span><b>{lsText(res.item)}</b></p>
            <p><span>店全体</span><b>{lsText(res.store)}</b></p>
            {gap != null && gap > 0 && <p className="lsgap">商品は店全体より {gap} 時間早く売れなくなっています{gap >= 2 ? '（売り切れの疑いの目安は2時間以上）' : ''}</p>}
            {res.item.kind === 'none' && <p className="lsgap">この日、店の販売はありましたが、この商品の販売記録はありません（入荷が無かった・棚に無かった・売れなかった、のどれかは分かりません）</p>}
            {res.store.kind === 'unknown' && <p className="lsgap">この店・日の売上データがありません。売れなかったのか、データが無いのかは分からないので「不明」としています</p>}
          </div>
        )}
        {q.data && res?.store.kind === 'h' && (
          <table className="lstb">
            <caption>時台ごとの販売数（根拠）</caption>
            <thead><tr><th>時台</th><th>この商品</th><th>店全体</th></tr></thead>
            <tbody>{ds.hours.map((h) => {
              const a = q.data!.item.get(h) || 0, b = q.data!.store.get(h) || 0;
              const li = res.item.kind === 'h' && res.item.h === h, ls = res.store.kind === 'h' && res.store.h === h;
              return (
                <tr key={h} className={(li ? 'li ' : '') + (ls ? 'ls ' : '')}>
                  <th>{hn(h)}</th>
                  <td><span className="lsbar"><i style={{ width: `${(a / mi) * 100}%` }} /></span>{a ? a.toLocaleString() : ''}{li && <em>商品の最終</em>}</td>
                  <td><span className="lsbar st"><i style={{ width: `${(b / ms) * 100}%` }} /></span>{b ? b.toLocaleString() : ''}{ls && <em>店の最終</em>}</td>
                </tr>
              );
            })}</tbody>
          </table>
        )}
        <div className="sobtn"><button onClick={onStockout}>この店・日の売り切れの疑いへ</button></div>
      </>}
      <p className="sonote">最終販売は、その日に売れた最後の時台です。営業時間や在庫は取り込んでいないので、欠品や閉店とは限りません。</p>
    </div>
  );
}

/**
 * 商品を選ぶ：条件シートと同じ形。部門・ライン・クラス・商品の段を、それぞれ1つずつ選ぶ。
 * 上の段を選ぶと下の段の候補はその中だけ。下の段だけ選べば、上の段は自動で決まる。
 * 候補の並びは、その店・日の金額の多い順（売上の無いものは後ろに「—」）
 */
function ItemPicker({ st, d, it, onClose, onPick }: { st: number; d: number; it: number | null; onClose: () => void; onPick: (id: number) => void }) {
  const ds = useApp((s) => s.ds)!;
  const chainOf = (l: number, id: number) => { const c: (number | null)[] = [null, null, null, null]; let x = id; for (let k = l; k >= 0; k--) { c[k] = x; x = ds.levels[k][x][1]; } return c; };
  const [ch, setCh] = useState<(number | null)[]>(() => (it != null ? chainOf(3, it) : [null, null, null, null]));
  const [pick, setPick] = useState<number | null>(null);
  const choose = (l: number, id: number) => {
    const up = chainOf(l, id);
    // 下の段は、選んだものの中にあるときだけ残す
    const next = [...up];
    for (let k = l + 1; k < 4; k++) { const v = ch[k]; next[k] = v != null && chainOf(k, v)[l] === id ? v : null; }
    setCh(next); setPick(null);
  };
  if (pick != null) return <LevelPick st={st} d={d} l={pick} ch={ch} onBack={() => setPick(null)} onClose={onClose} onChoose={(id) => choose(pick, id)} />;
  const item = ch[3];
  return (
    <Shell titleId="ipk" title={<h2 id="ipk">商品を選ぶ</h2>} sub="段ごとに1つずつ選ぶ。下の段だけ選んでもよい" onClose={onClose}
      foot={<div className="csf"><span><b>{item != null ? ds.levels[3][item][0] : '商品を選んでください'}</b>{ds.stores[st]}店・{ds.dates[d].label}</span>
        <button className="link" onClick={() => setCh([null, null, null, null])}>すべてに戻す</button>
        <button className="ok" disabled={item == null} onClick={() => item != null && onPick(item)}>この商品で見る</button></div>}>
      <ul className="cndl" role="list">
        {[0, 1, 2, 3].map((l) => (
          <li key={l} className={l === 3 ? 'on' : ''}>
            <span className="cndn">{LV[l]}</span>
            <button className="cndv" onClick={() => setPick(l)} aria-label={`${LV[l]}を選ぶ（いま：${ch[l] != null ? ds.levels[l][ch[l]!][0] : 'すべて'}）`}>
              <span>{ch[l] != null ? ds.levels[l][ch[l]!][0] : l === 3 ? '選んでください' : 'すべて'}</span><i aria-hidden="true">›</i>
            </button>
          </li>
        ))}
      </ul>
      <p className="mut cndh">上の段を選ぶと、下の段の候補はその中だけになります。商品の段だけ開いて、名前やコードで探すこともできます。</p>
    </Shell>
  );
}

/** 1つの段の候補から1つ選ぶ（その店・日の金額の多い順。名前・コードで絞れる） */
function LevelPick({ st, d, l, ch, onBack, onClose, onChoose }: { st: number; d: number; l: number; ch: (number | null)[]; onBack: () => void; onClose: () => void; onChoose: (id: number) => void }) {
  const ds = useApp((s) => s.ds)!;
  const unit = useApp((s) => s.v.unit);
  // いちばん近い、選んである上の段で絞る
  let up = -1; for (let k = l - 1; k >= 0; k--) if (ch[k] != null) { up = k; break; }
  const par = up >= 0 ? `AND ${LCOL[up]} = ${ch[up]! | 0}` : '';
  const amt = useSql([`SELECT ${LCOL[l]} AS k, sum(a)::DOUBLE AS a, sum(q)::DOUBLE AS q FROM facts WHERE store = ${st | 0} AND d = ${d | 0} ${par} GROUP BY 1`],
    ([r]) => new Map(r.map((x) => [Number(x.k), [Number(x.a), Number(x.q)] as [number, number]])), [l, up, ch[up]]);
  const [q, setQ] = useState('');
  const all = useMemo(() => {
    const anc = (id: number) => { let x = id; for (let k = l; k > up; k--) x = ds.levels[k][x][1]; return x; };
    const out = ds.levels[l].map((_, i) => i).filter((i) => up < 0 || anc(i) === ch[up]);
    const m = amt.data;
    return out.sort((a, b) => (m?.get(b)?.[0] ?? -1) - (m?.get(a)?.[0] ?? -1) || ds.levels[l][a][0].localeCompare(ds.levels[l][b][0], 'ja'));
  }, [ds, l, up, ch, amt.data]);
  const ws = q.split(/[\s　]+/).map(norm).filter(Boolean);
  const shown = ws.length ? all.filter((i) => { const n = norm(ds.levels[l][i][0]), c = ds.levels[l][i][2]; return ws.every((w) => n.includes(w) || c.startsWith(w)); }) : all;
  const MAXN = 200;
  return (
    <Shell titleId="lvp" title={<h2 id="lvp">{LV[l]}を選ぶ</h2>} sub={`${up >= 0 ? `${ds.levels[up][ch[up]!][0]}の中の` : ''}${all.length}件・${ds.stores[st]}店・${ds.dates[d].label}の金額の多い順`} onClose={onClose} onBack={onBack}>
      {all.length > 12 && <div className="srq"><input type="text" placeholder="名前かコードで絞る" aria-label={`${LV[l]}を名前かコードで絞る`} value={q} onChange={(e) => setQ(e.target.value)} />
        {q && <button className="ib" aria-label="言葉を消す" onClick={() => setQ('')}>×</button>}</div>}
      <SqlNote q={amt} what="金額の集計" />
      <ul className="srl ipl">{shown.slice(0, MAXN).map((id) => {
        const a = amt.data?.get(id);
        const p = l > 0 && up < l - 1 ? ds.levels[l - 1][ds.levels[l][id][1]][0] : '';
        return (
          <li key={id}><button aria-current={ch[l] === id || undefined} onClick={() => onChoose(id)}
            aria-label={`${ds.levels[l][id][0]}${a ? `、この日 ${money(a[0], unit)}` : '、この日の販売なし'}`}>
            <b>{ds.levels[l][id][0]}</b><em>{a ? money(a[0], unit) : '—'}</em>
            <small>{a ? `${a[1].toLocaleString()}点` : 'この日の販売なし'}{p ? `・${p}` : ''}{l === 3 ? `・${ds.levels[3][id][2]}` : ''}</small>
          </button></li>
        );
      })}</ul>
      {shown.length > MAXN && <p className="mut srn">ほか{shown.length - MAXN}件。言葉で絞ってください</p>}
      {!shown.length && <p className="mut srn">当てはまるものがありません</p>}
    </Shell>
  );
}

/**
 * クラスの一覧：縦に商品（同じクラス・よく売れている順）、横に期間の日、マスに商品の最終販売の時台。
 * 店全体の最終販売より2時間以上早い日は赤。売れていない日は「·」、店の記録が無い日は「－」。マスをタップでその商品・日のグラフと根拠へ
 */
function LsMatrix({ st, d, pd, ids, it, onPick }: { st: number; d: number; pd: number[]; ids: number[]; it: number; onPick: (it: number, d: number) => void }) {
  const ds = useApp((s) => s.ds)!;
  const cls = ds.levels[3][it][1];
  const q = useSql([
    closeSql(st, pd),
    // 売れた時台＝その時台の差し引き数量がプラス（表・売り切れと同じ。lib/lastsale.ts）
    `SELECT k, d, max(h) AS h FROM (SELECT item AS k, d, h FROM facts WHERE store = ${st | 0} AND d IN ${inList(pd)} AND cls = ${cls | 0} GROUP BY 1, 2, 3 HAVING sum(q) > 0) GROUP BY 1, 2`,
  ], ([c, r]) => {
    const close = new Map(c.map((z) => [Number(z.d), Number(z.c)]));
    const last = new Map<number, Map<number, number>>();
    for (const z of r) { const k = Number(z.k); let m = last.get(k); if (!m) last.set(k, (m = new Map())); m.set(Number(z.d), Number(z.h)); }
    return { close, last };
  }, [st, pd, cls]);
  const box = useRef<HTMLDivElement>(null);
  // 開いたとき、選んでいる日の列が見えるように横へ送る
  useEffect(() => {
    const el = box.current, th = el?.querySelector<HTMLElement>('thead th.on'), first = el?.querySelector<HTMLElement>('thead th');
    if (el && th && first) el.scrollLeft = Math.max(0, th.offsetLeft - first.offsetWidth - 40);
  }, [q.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const early = (k: number) => { let n = 0; for (const x of pd) { const h = q.data?.last.get(k)?.get(x), c = q.data?.close.get(x); if (h != null && c != null && c - h >= 2) n++; } return n; };
  return (
    <>
      <p className="sohelp">クラス「{ds.levels[2][cls][0]}」の{ids.length}商品 × 期間の{pd.length}日。マスは商品の最終販売の時台（数字＝○時台）。<b>赤＝店全体の最終販売より2時間以上早い</b>、·＝販売記録なし、－＝店の記録なし。名前の右の「早」は赤の日数。マスをタップで、その商品・日のグラフと根拠へ。</p>
      <SqlNote q={q} what="最終販売の一覧の集計" />
      {q.data && (
        <div className="mx lsmx" ref={box}>
          <table>
            <thead><tr><th>商品</th><th className="lsn">早</th>{pd.map((x) => <th key={x} className={x === d ? 'on' : ''}>{ds.dates[x].label.replace(/\(.\)$/, '')}<small>{ds.dates[x].label.match(/\((.)\)$/)?.[1]}</small></th>)}</tr></thead>
            <tbody>
              <tr className="mt"><th>店全体</th><td className="lsn" />{pd.map((x) => { const c = q.data!.close.get(x); return <td key={x}>{c != null ? c : '－'}</td>; })}</tr>
              {ids.map((k) => (
                <tr key={k} className={k === it ? 'cur' : ''}>
                  <th title={ds.levels[3][k][0]}>{ds.levels[3][k][0]}</th>
                  <td className="lsn">{early(k) || ''}</td>
                  {pd.map((x) => {
                    const h = q.data!.last.get(k)?.get(x), c = q.data!.close.get(x);
                    const e = h != null && c != null && c - h >= 2;
                    const txt = c == null ? '－' : h == null ? '·' : String(h);
                    return (
                      <td key={x} data-c className={(e ? 'early' : '') + (k === it && x === d ? ' on' : '') + (h == null ? ' nil' : '')} {...tapRow(() => onPick(k, x))}
                        aria-label={`${ds.levels[3][k][0]} ${ds.dates[x].label}：${c == null ? '店の記録なし' : h == null ? '販売記録なし' : `最終販売 ${hn(h)}（店全体 ${hn(c)}）`}`}>{txt}</td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
