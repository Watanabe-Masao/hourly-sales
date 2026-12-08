// 売り切れの画面（StockoutB.tsx）の共通の部品：画面の状態の形と、店全体の最終販売の一覧
import { useSql } from '../data/useSql';
import { useApp } from '../state/store';
import { hn } from '../lib/period';
import { closeSql } from '../lib/stockout';
import { tapRow } from './a11y';
import { SqlNote } from './SqlNote';

export type SoState = { st: number | null; d: number | null; it: number | null;
  /** グラフなどから持ってきた範囲（表の指定と違うときだけ）：日・店・項目（UI-04） */ dates?: number[]; store?: number;
  tab?: 'list' | 'sum' | 'close'; lsm?: 'g' | 't'; /** まとめ方（0〜2＝部門・ライン・クラスごと、3＝単品ごと。未指定なら自動） */ lv?: number; /** 見方（list＝どこで、when＝いつ止まるか）と、いつ の並べ方（d＝日ごと、w＝週ごと） */ vw?: 'list' | 'when'; wg?: 'd' | 'w'; /** 単品を、疑いのあるものだけに絞る（ふだんは売れた単品すべてを並べる） */ only?: boolean };

/**
 * 店全体の最終販売の一覧（縦：日、横：店）。その日に店の全商品で最後に売れた時台（営業時間ではない）。
 * その店のいつも（期間でいちばん多い時台）より早い日に「早」と印。売上の無い日は「記録なし」。タップでその店・日の売り切れの疑いへ
 */
export function CloseTable({ pd, st, d, onPick }: { pd: number[]; st: number | null; d: number | null; onPick: (st: number, d: number) => void }) {
  const ds = useApp((s) => s.ds)!;
  const q = useSql(ds.stores.map((_, i) => closeSql(i, pd)), (rs) => rs.map((r) => new Map(r.map((z) => [Number(z.d), Number(z.c)]))));
  const usual = (q.data ?? []).map((m) => {
    const cnt = new Map<number, number>();
    m.forEach((c) => cnt.set(c, (cnt.get(c) || 0) + 1));
    return [...cnt.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0]?.[0] ?? null;
  });
  return (
    <>
      <p className="sohelp">その日に店の全商品で最後に売れた時台です。営業時間を取り込んでいるわけではないので、閉店時刻とは限りません。いつもより早い日に「早」、売上の記録が無い日は「記録なし」。マスをタップで、上の店・日をその日に。</p>
      <SqlNote q={q} />
      {q.data && (
        <div className="mx clt">
          <table>
            <thead>
              <tr><th>日付</th>{ds.stores.map((x) => <th key={x}>{x}店</th>)}</tr>
            </thead>
            <tbody>
              <tr className="mt"><th>いつも</th>{usual.map((u, i) => <td key={i}>{u != null ? hn(u) : '—'}</td>)}</tr>
              {pd.map((dd) => (
                <tr key={dd}>
                  <th>{ds.dates[dd].label}</th>
                  {ds.stores.map((_, i) => {
                    const c = q.data![i].get(dd), early = c != null && usual[i] != null && c < usual[i]!;
                    if (c == null) return <td key={i} className="off">記録なし</td>;
                    return (
                      <td key={i} className={(early ? 'early' : '') + (st === i && d === dd ? ' on' : '')} {...tapRow(() => onPick(i, dd))}
                        aria-label={`${ds.stores[i]}店 ${ds.dates[dd].label} 店全体の最終販売 ${hn(c)}${early ? '（いつもより早い）' : ''}`}>
                        {hn(c)}{early && <em>早</em>}
                      </td>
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
