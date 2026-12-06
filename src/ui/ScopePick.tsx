// 「○○ 計」を押したときの選び直し：全部門・上の階層・同じ階層のほかの項目（野菜→果物など）へ、表の形はそのままで切り替える
import { useMemo } from 'react';
import { useTarget } from './target';
import { useApp, LV } from '../state/store';
import { useSql } from '../data/useSql';
import { tableWhere } from '../lib/agg';
import { LCOL } from '../lib/sql';
import { money } from '../lib/fmt';
import { Shell } from './Shell';
import { SqlNote } from './SqlNote';
import { changeView } from './toast';

export function ScopePick({ onClose }: { onClose: () => void }) {
  const ds = useApp((s) => s.ds)!;
  const tg = useTarget();
  const { v, set } = tg;
  // 並べる階層：開いている項目と同じ階層（全部門なら部門）。その親の中の項目を並べる
  const l = Math.max(0, v.path.length - 1);
  const par = v.path.slice(0, l);
  const cur = v.path.length ? v.path[l] : null;
  const amt = useSql([`SELECT ${LCOL[l]} AS k, sum(a)::DOUBLE AS a FROM facts WHERE ${tableWhere(ds, { ...v, path: par }).join(' AND ')} GROUP BY 1`],
    ([r]) => new Map(r.map((x) => [Number(x.k), Number(x.a)])), [l, par.join()]);
  const items = useMemo(() => {
    const out = ds.levels[l].map((_, i) => i).filter((i) => !l || ds.levels[l][i][1] === par[l - 1]);
    const m = amt.data;
    return out.sort((a, b) => (m?.get(b) ?? -1) - (m?.get(a) ?? -1));
  }, [ds, l, par, amt.data]);
  const go = (path: number[], name: string) => {
    onClose();
    if (path.join() === v.path.join()) return;
    changeView(`${name}にしました`, () => set({ path }), tg);
  };
  const up = par.map((id, k) => ({ path: par.slice(0, k + 1), name: ds.levels[k][id][0] }));
  return (
    <Shell titleId="scp" title={<h2 id="scp">見る範囲</h2>} sub={`表の形（列・指標・行の階層）はそのままで、範囲だけ替える`} onClose={onClose}>
      <SqlNote q={amt} what="金額の集計" />
      <ul className="srl scpl">
        <li><button aria-current={!v.path.length || undefined} onClick={() => go([], '全部門')}><b>全部門</b><em /></button></li>
        {up.map((u) => <li key={u.path.join()}><button className="scpup" onClick={() => go(u.path, u.name)}><b>{u.name}</b><em /><small>上の階層</small></button></li>)}
        <li className="scph" aria-hidden="true">{par.length ? `${ds.levels[l - 1][par[l - 1]][0]}の中の` : ''}{LV[l]}（{items.length}）</li>
        {items.map((id) => (
          <li key={id}><button aria-current={id === cur || undefined} onClick={() => go([...par, id], ds.levels[l][id][0])}>
            <b>{ds.levels[l][id][0]}</b><em>{amt.data?.get(id) != null ? money(amt.data.get(id)!, v.unit) : '—'}</em>
          </button></li>
        ))}
      </ul>
    </Shell>
  );
}
