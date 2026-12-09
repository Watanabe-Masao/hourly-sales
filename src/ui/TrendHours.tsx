// 推移の時間帯：まとまり（日・同曜日・週）ごとに、いちばん売れる時台・売上の半分に届く時台・最後に売れた時台がどう動いたか。
// 売り切れが早まってきているか（最後に売れた時台が前へ寄ってきているか）を、ここで見る
import { useMemo } from 'react';
import { useApp, useCond } from '../state/store';
import { useSql } from '../data/useSql';
import { dayBlocks, sameDowBlocks, TREND_LABEL, trendHoursSql, trendLastSql, trendModes, weekBlocks, weekLabel, type TrendMode } from '../lib/trend';
import { reachAt } from '../lib/metrics';
import { lastOf } from '../lib/lastsale';
import { LAST_MIN_SD, LAST_SHIFT, lastShift } from '../lib/claims';
import { SD } from '../lib/compare';
import { nodeName, type Scope } from '../lib/scope';
import type { DateSelection } from '../lib/datesel';

export function TrendHours({ sc, psel }: { sc: Scope; psel: DateSelection }) {
  const ds = useApp((s) => s.ds)!;
  const v = useApp((s) => s.v), set = useApp((s) => s.set);
  const cond = useCond();
  const tms = trendModes(psel.calendar);
  const tm: TrendMode = v.tm && tms.includes(v.tm) ? v.tm : tms[0];
  const weeks = useMemo(() => {
    const end = psel.dates.length ? psel.dates[psel.dates.length - 1] : ds.dates.length - 1;
    return tm === 'd' ? dayBlocks(ds.dates, end) : tm === 's' ? sameDowBlocks(ds.dates, psel.calendar) : weekBlocks(ds.dates, end);
  }, [ds, psel, tm]);
  const mi = v.metric === 'q' ? 0 : 1;
  const q = useSql(weeks.length >= 2 ? [trendHoursSql(ds, sc, weeks, cond), trendLastSql(ds, sc, weeks, cond, SD)] : null, ([hr, lr]) => {
    const at = new Map<number, number>(); weeks.forEach((w, i) => w.dates.forEach((d) => at.set(d, i)));
    const hIdx = new Map(sc.hours.map((h, i) => [h, i]));
    const H = weeks.map(() => sc.hours.map(() => 0));
    for (const r of hr) { const i = at.get(Number(r.d)), k = hIdx.get(Number(r.h)); if (i != null && k != null) H[i][k] += Number(mi ? r.a : r.q); }
    const L = weeks.map(() => new Map<number, number>());
    for (const r of lr) { if (r.h == null) continue; const sd = Number(r.sd), i = at.get(sd % SD); if (i != null) L[i].set(sd, Number(r.h)); }
    return { H, last: L.map((m) => lastOf(m)), n: L.map((m) => m.size) };
  }, [weeks, mi, sc, cond]);
  const hl = (h: number | null) => (h == null ? '—' : h >= 24 ? `翌${h - 24}時台` : `${h}時台`);
  const head = (
    <>
      <h4>{nodeName(ds, sc.node)}の売れる時間は動いているか<small>{TREND_LABEL[tm]}・{mi ? '金額' : '数量'}</small></h4>
      {tms.length > 1 && (
        <div className="gbq" role="group" aria-label="推移の並べ方">
          {tms.map((k) => <button key={k} aria-pressed={tm === k} onClick={() => set({ tm: k })}>{TREND_LABEL[k]}</button>)}
        </div>
      )}
    </>
  );
  if (weeks.length < 2) return <section className="ch gb">{head}<p className="mut">並べられるまとまりが2つありません（データの始まりより前にはさかのぼれません）</p></section>;
  if (q.error) return <section className="ch gb">{head}<p className="err">集計できませんでした：{q.error}</p></section>;
  if (!q.data || !q.fresh) return <section className="ch gb">{head}<p className="mut">集計中…</p></section>;
  const rows = weeks.map((w, i) => {
    const h = q.data!.H[i], any = h.some((x) => x !== 0);
    let pk = -1; h.forEach((x, k) => { if (x > 0 && (pk < 0 || x > h[pk])) pk = k; });
    const half = any ? reachAt(h, 0.5) : null;
    return { w, peak: pk >= 0 ? sc.hours[pk] : null, half: half != null ? sc.hours[half] : null, last: q.data!.last[i], n: q.data!.n[i] };
  });
  const n = rows.length - 1, cur = rows[n], prev = rows[n - 1];
  const dl = cur.last != null && prev.last != null ? cur.last - prev.last : null;
  // 「早い・遅い」は文なので、線（2時間・店×日3以上）を満たしたときだけ（lib/claims.ts）
  const vd = dl == null ? 'na' : lastShift(dl, cur.n, prev.n);
  const arrow = (a: number | null, b: number | null) => (a == null || b == null || a === b ? '' : a < b ? ' ↓' : ' ↑');
  return (
    <section className="ch gb">
      {head}
      <p className="gbs">最後に売れた時台：直近 <b>{hl(cur.last)}</b>{dl != null && <>（前より {vd === 'na' ? `決められない：店×日が${LAST_MIN_SD}未満` : vd === 'no' ? `差は${LAST_SHIFT}時間未満` : dl < 0 ? <b className="mv dn">{-dl}時間早い</b> : <b className="mv up">{dl}時間遅い</b>}・店×日 前 {prev.n}・直近 {cur.n}）</>}</p>
      <table className="ctb">
        <thead><tr><th /><th>いちばん売れる</th><th>半分に届く</th><th>最後に売れた</th></tr></thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}><th>{weekLabel(r.w)}</th><td>{hl(r.peak)}</td><td>{hl(r.half)}{i ? arrow(r.half, rows[i - 1].half) : ''}</td><td>{hl(r.last)}{i ? arrow(r.last, rows[i - 1].last) : ''}</td></tr>
          ))}
        </tbody>
      </table>
      <p className="gbn">最後に売れた時台は、店×日ごとの最後の時台の真ん中。↓＝前のまとまりより早い（売り切れが早まった疑い）</p>
    </section>
  );
}
