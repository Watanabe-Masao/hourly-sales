// 比べるの時間帯：最後に売れた時台（売り切れの目安）を A と B で並べる。A で早まったものほど上（売り切れの疑い）
import { useMemo } from 'react';
import { useApp, LV } from '../state/store';
import { useSql } from '../data/useSql';
import { lastByRow, lastSideSql } from '../lib/lastsale';
import type { Sides } from '../lib/compare';

export function CmpLast({ sides, level }: { sides: Sides; level: number }) {
  const ds = useApp((s) => s.ds)!;
  const v = useApp((s) => s.v);
  const sqls = useMemo(() => (sides.cur.length && sides.base.length ? [lastSideSql(ds, v, sides.cur), lastSideSql(ds, v, sides.base)] : null), [ds, v, sides]);
  const q = useSql(sqls, ([a, b]) => ({ a: lastByRow(a as never), b: lastByRow(b as never) }));
  if (!sqls) return null;
  if (q.error) return <p className="err">集計できませんでした：{q.error}</p>;
  if (!q.data || !q.fresh) return <p className="mut">集計中…</p>;
  const hl = (h: number) => (h >= 24 ? `翌${h - 24}時台` : `${h}時台`);
  const rows = [...q.data.a.entries()].flatMap(([id, a]) => { const b = q.data!.b.get(id); return b == null || !ds.levels[level]?.[id] ? [] : [{ id, a, b, d: a - b }]; })
    .sort((x, y) => x.d - y.d || y.b - x.b);
  const early = rows.filter((x) => x.d < 0).length;
  return (
    <section className="ch gb">
      <h4>最後に売れた時台<small>{LV[level]}ごと・店×日の真ん中</small></h4>
      <p className="gbs">A で早まった {LV[level]} <b>{early}</b>件（早まったものほど上。売り切れの疑い）</p>
      <ul className="cll">
        {rows.map((x) => (
          <li key={x.id} className="cl"><div className="clr">
            <span className={'clb ' + (x.d < 0 ? 'b-dn' : x.d > 0 ? 'b-up' : 'b-flat')}>{x.d < 0 ? '↓' : x.d > 0 ? '↑' : '→'}</span>
            <span className="cln">{ds.levels[level][x.id][0]}<small>B {hl(x.b)} → A {hl(x.a)}</small></span>
            <span className="cld"><b className={x.d < 0 ? 'dn' : x.d > 0 ? 'up' : ''}>{x.d === 0 ? '同じ' : `${x.d > 0 ? '＋' : '−'}${Math.abs(x.d)}時間`}</b></span>
          </div></li>
        ))}
      </ul>
      {!rows.length && <p className="mut">両方で売れた{LV[level]}がありません</p>}
    </section>
  );
}
