// 比べるの時間帯：最後に売れた時台（売り切れの目安）を A と B で並べる。A で早まったものほど上（売り切れの疑い）
import { useMemo } from 'react';
import { useApp, LV } from '../state/store';
import { useSql } from '../data/useSql';
import { lastByRow, lastSideSql } from '../lib/lastsale';
import { LAST_MIN_SD, LAST_SHIFT, lastShift } from '../lib/claims';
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
  // 判定は3つ（lib/claims.ts lastShift）：2時間以上動いて両側に店×日が3以上なら動いた、差が2時間未満なら「差は2時間未満」、店×日が足りなければ決められない
  const rows = [...q.data.a.entries()].flatMap(([id, a]) => { const b = q.data!.b.get(id); return b == null || !ds.levels[level]?.[id] ? [] : [{ id, a: a.h, b: b.h, na: a.n, nb: b.n, d: a.h - b.h, vd: lastShift(a.h - b.h, a.n, b.n) }]; })
    .sort((x, y) => (x.vd === 'na' ? 1 : 0) - (y.vd === 'na' ? 1 : 0) || x.d - y.d || y.b - x.b);
  const early = rows.filter((x) => x.vd === 'yes' && x.d < 0).length, na = rows.filter((x) => x.vd === 'na').length;
  return (
    <section className="ch gb">
      <h4>最後に売れた時台<small>{LV[level]}ごと・店×日の真ん中</small></h4>
      <p className="gbs">A で{LAST_SHIFT}時間以上早まった {LV[level]} <b>{early}</b>件（売り切れの疑い。両側に店×日が{LAST_MIN_SD}以上あるものだけ）{na > 0 && <>・決められない {na}件</>}</p>
      <ul className="cll">
        {rows.map((x) => (
          <li key={x.id} className="cl"><div className="clr">
            <span className={'clb ' + (x.vd === 'na' ? 'b-na' : x.vd === 'no' ? 'b-flat' : x.d < 0 ? 'b-dn' : 'b-up')}>{x.vd === 'na' ? '—' : x.vd === 'no' ? '→' : x.d < 0 ? '↓' : '↑'}</span>
            <span className="cln">{ds.levels[level][x.id][0]}<small>B {hl(x.b)} → A {hl(x.a)}（店×日 B {x.nb}・A {x.na}）</small></span>
            <span className="cld"><b className={x.vd !== 'yes' ? '' : x.d < 0 ? 'dn' : 'up'}>{x.vd === 'na' ? '決められない' : x.vd === 'no' ? `差は${LAST_SHIFT}時間未満` : `${x.d > 0 ? '＋' : '−'}${Math.abs(x.d)}時間`}</b></span>
          </div></li>
        ))}
      </ul>
      {!rows.length && <p className="mut">両方で売れた{LV[level]}がありません</p>}
    </section>
  );
}
