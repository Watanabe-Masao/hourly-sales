// 最終販売を調べる：店・日・商品を選ぶと、「商品の最終販売」と「店全体の最終販売」を並べ、時台ごとの販売数を根拠として見せる
//  ・最終販売＝その日に売れた最後の時台。営業時間や在庫を取り込んでいないので、欠品・閉店とは呼ばない
//  ・「販売記録なし」（店の販売はあったが、この商品は売れていない）と「不明」（この店・日のデータが無い）を分ける
import { useMemo, useState } from 'react';
import { useSql } from '../data/useSql';
import { useApp } from '../state/store';
import { hn } from '../lib/period';
import { inList } from '../lib/sql';
import { Search } from './Search';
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

export function LastSale({ st, d, it, onItem, onStockout }: { st: number; d: number; it: number | null; onItem: (i: number) => void; onStockout: () => void }) {
  const ds = useApp((s) => s.ds)!;
  const [srch, setSrch] = useState(false);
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
      <button className="lsit" onClick={() => setSrch(true)} aria-label={`商品を選ぶ（いま：${it != null ? ds.levels[3][it][0] : 'なし'}）`}>
        <small>商品</small><b>{it != null ? ds.levels[3][it][0] : '商品を選んでください'}</b><i aria-hidden="true">›</i>
      </button>
      {srch && <Search only={3} title="商品を選ぶ" onClose={() => setSrch(false)} onPick={([, id]) => { setSrch(false); onItem(id); }} />}
      {it != null && <>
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
