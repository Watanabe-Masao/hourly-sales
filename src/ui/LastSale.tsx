// 最終販売を調べる：店・日・商品を選ぶと、「商品の最終販売」と「店全体の最終販売」を並べ、時台ごとの販売数を根拠として見せる
//  ・最終販売＝その日に売れた最後の時台。営業時間や在庫を取り込んでいないので、欠品・閉店とは呼ばない
//  ・「販売記録なし」（店の販売はあったが、この商品は売れていない）と「不明」（この店・日のデータが無い）を分ける
import { useEffect, useMemo, useRef, useState } from 'react';
import { useSql } from '../data/useSql';
import { useApp } from '../state/store';
import { hn } from '../lib/period';
import { inList, LCOL } from '../lib/sql';
import { LV } from '../state/store';
import { searchNodes, levelAmounts } from '../lib/search';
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
 * 商品を選ぶ：部門 → ライン → クラス → 商品とたどる（ドリルダウン）。並びは、その店・日の金額の多い順（売上の無いものは後ろに「—」）。
 * 言葉を入れると、全部の商品から名前・コードで探す。はじめは、今の商品のクラスを開く
 */
function ItemPicker({ st, d, it, onClose, onPick }: { st: number; d: number; it: number | null; onClose: () => void; onPick: (id: number) => void }) {
  const ds = useApp((s) => s.ds)!;
  const unit = useApp((s) => s.v.unit);
  const [path, setPath] = useState<number[]>(() => {
    if (it == null) return [];
    const c = ds.levels[3][it][1], l = ds.levels[2][c][1], p = ds.levels[1][l][1];
    return [p, l, c];
  });
  const [q, setQ] = useState('');
  const lv = path.length; // 0=部門の一覧 … 3=商品の一覧
  const par = lv ? `AND ${LCOL[lv - 1]} = ${path[lv - 1] | 0}` : '';
  const amt = useSql([`SELECT ${LCOL[lv]} AS k, sum(a)::DOUBLE AS a, sum(q)::DOUBLE AS q FROM facts WHERE store = ${st | 0} AND d = ${d | 0} ${par} GROUP BY 1`],
    ([r]) => new Map(r.map((x) => [Number(x.k), [Number(x.a), Number(x.q)] as [number, number]])), [lv, path]);
  const kids = useMemo(() => {
    const out: number[] = [];
    ds.levels[lv].forEach(([, p], i) => { if (!lv || p === path[lv - 1]) out.push(i); });
    const m = amt.data;
    return out.sort((a, b) => (m?.get(b)?.[0] ?? -1) - (m?.get(a)?.[0] ?? -1) || ds.levels[lv][a][0].localeCompare(ds.levels[lv][b][0], 'ja'));
  }, [ds, lv, path, amt.data]);
  const amts = useMemo(() => levelAmounts(ds), [ds]);
  const hits = useMemo(() => (q.trim() ? searchNodes(ds.levels, q, 60, amts, 3) : null), [ds, q, amts]);
  const crumb = [{ n: '全部門', k: 0 }, ...path.map((id, l) => ({ n: ds.levels[l][id][0], k: l + 1 }))];
  return (
    <Shell titleId="ipk" title={<h2 id="ipk">商品を選ぶ</h2>} sub={`${ds.stores[st]}店・${ds.dates[d].label}の金額の多い順。商品まで下りて選ぶ`} onClose={onClose}
      onBack={lv && !hits ? () => setPath(path.slice(0, -1)) : undefined}>
      <div className="srq">
        <input type="text" placeholder="名前かコードで探す（全部の商品から）" aria-label="商品を名前かコードで探す" value={q} onChange={(e) => setQ(e.target.value)} />
        {q && <button className="ib" aria-label="言葉を消す" onClick={() => setQ('')}>×</button>}
      </div>
      {hits ? <>
        <p className="mut srn" aria-live="polite">{hits.hits.length ? `${hits.hits.length + hits.more}件` : '見つかりませんでした'}</p>
        <ul className="srl">{hits.hits.map((h) => (
          <li key={h.id}><button onClick={() => onPick(h.id)} aria-current={h.id === it || undefined}>
            <span className="srlv">商品</span><b>{h.name}</b><em>{money(h.amt, unit)}</em>{h.up && <small>{h.up}</small>}
          </button></li>))}
        </ul>
      </> : <>
        <nav className="crumb ipcr" aria-label="たどった階層">{crumb.map((c, i) => <span key={c.k}>{i > 0 && <i aria-hidden="true">›</i>}
          <button aria-current={c.k === lv || undefined} onClick={() => setPath(path.slice(0, c.k))}>{c.n}</button></span>)}</nav>
        <p className="mut srn">{LV[lv]}（{kids.length}）{lv < 3 ? '　タップで中へ' : '　タップで選ぶ'}</p>
        <SqlNote q={amt} what="金額の集計" />
        <ul className="srl ipl">{kids.map((id) => {
          const a = amt.data?.get(id);
          return (
            <li key={id}><button aria-current={lv === 3 && id === it || undefined} onClick={() => (lv < 3 ? setPath([...path, id]) : onPick(id))}
              aria-label={`${ds.levels[lv][id][0]}${a ? `、この日 ${money(a[0], unit)}` : '、この日の販売なし'}${lv < 3 ? '、中へ' : '、選ぶ'}`}>
              <b>{ds.levels[lv][id][0]}</b><em>{a ? money(a[0], unit) : '—'}</em>
              <small>{a ? `${a[1].toLocaleString()}点` : 'この日の販売なし'}{lv < 3 ? '' : `・${ds.levels[3][id][2]}`}</small>
              {lv < 3 && <i className="ipgo" aria-hidden="true">›</i>}
            </button></li>
          );
        })}</ul>
      </>}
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
    `SELECT item AS k, d, max(h) AS h FROM facts WHERE store = ${st | 0} AND d IN ${inList(pd)} AND cls = ${cls | 0} AND q > 0 GROUP BY 1, 2`,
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
