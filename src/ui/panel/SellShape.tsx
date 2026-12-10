// 売れ方の型（持続型）：項目ごとに、売れた時台が 長く続く・続く・とびとび・短く固まる のどれか。
// 帯の濃さ＝その時台に売れた日の割合。型の名前は、同じ型の日が線以上のときだけ（lib/claims.ts）。それ以外は「— 決められない」
import { useApp, LV } from '../../state/store';
import { useSql } from '../../data/useSql';
import { shapes, shapeSql, SHAPE_LABEL } from '../../lib/profiles';
import { SHAPE_MIN_DAYS, SHAPE_MIN_Q, SHAPE_SHARE } from '../../lib/claims';
import type { Scope } from '../../lib/scope';
import type { Cond } from '../../lib/cond';

export function SellShape({ sc, cond, kids, level }: { sc: Scope; cond: Cond; kids: { id: number; name: string }[]; level: number }) {
  const ds = useApp((s) => s.ds)!;
  const q = useSql([shapeSql(ds, sc, cond)], ([r]) => new Map(shapes(r as never, sc.hours).map((x) => [x.id, x])), [sc, cond]);
  const head = <h4>売れ方の型<small>{LV[level]}・{SHAPE_MIN_Q}点以上の店×日</small></h4>;
  if (q.error) return <section className="ch gb">{head}<p className="err">集計できませんでした：{q.error}</p></section>;
  if (!q.data || !q.fresh) return <section className="ch gb">{head}<p className="mut">集計中…</p></section>;
  return (
    <section className="ch gb">
      {head}
      <ul className="shl">
        {kids.map((k) => {
          const x = q.data!.get(k.id);
          return (
            <li key={k.id}>
              <span className="shn">{k.name}</span>
              <span className="shb" aria-hidden="true">{sc.hours.map((h, i) => <i key={h} style={{ opacity: x ? 0.12 + 0.88 * x.hourShare[i] : 0.12 }} />)}</span>
              <span className={'sht' + (x?.shape ? '' : ' na')}>{x?.shape ? SHAPE_LABEL[x.shape] : '—'}<small>{x ? `${x.days}日` : '0日'}</small></span>
            </li>
          );
        })}
      </ul>
      <p className="gbn">帯の濃さ＝その時台に売れた日の割合（{sc.hours[0]}〜{sc.hours[sc.hours.length - 1]}時台）。型は、店×日が{SHAPE_MIN_DAYS}以上で、同じ型の日が{Math.round(SHAPE_SHARE * 100)}%以上のときだけ。— は日によって型が違うか、日が足りない（決められない）。長く続く＝時台の4分の3以上で売れた、短く固まる＝3時間以内、続く＝間が空かない、とびとび＝間が空く</p>
    </section>
  );
}
