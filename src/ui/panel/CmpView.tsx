// グラフの「並べる」：今見ているもの（基準）と、並べる相手を、同じ時台・同じ指標で並べる（CA01〜CA09）。
// 並べる相手は共通の設定（表の指定の cmp）。グラフの種類（時間帯・内訳・日別…）を変えても、この欄は残る
import { useMemo } from 'react';
import { useSql } from '../../data/useSql';
import { useApp } from '../../state/store';
import { cmpLabel, cmpSides, parseCmp, type Sides } from '../../lib/compare';
import { diffRate, pct, dayAvg } from '../../lib/metrics';
import { nodeName, sideHoursSql, type Scope } from '../../lib/scope';
import type { Cond } from '../../lib/cond';
import { dText, hLabel } from '../../lib/period';
import { money, fmtInt } from '../../lib/fmt';
import { SqlNote } from '../SqlNote';

type Row = { x: number; q: number; a: number };

export function CmpView({ sc, cond, mi, onChange, onOff }: { sc: Scope; cond: Cond; mi: 0 | 1; onChange: () => void; onOff: () => void }) {
  const ds = useApp((s) => s.ds)!;
  const v = useApp((s) => s.v);
  const c = parseCmp(v.cmp);
  const sides = useMemo<Sides | null>(() => cmpSides(ds, c, sc.dates, sc.store, sc.node), [ds, v.cmp, sc]); // eslint-disable-line react-hooks/exhaustive-deps
  const q = useSql(sides ? [sideHoursSql(ds, sides.curNode, sides.cur, sc.hours, cond), sideHoursSql(ds, sides.baseNode, sides.base, sc.hours, cond)] : null,
    ([a, b]) => ({ cur: a as unknown as Row[], base: b as unknown as Row[] }));
  if (c.k === 'off') return null;
  const name = cmpLabel(ds, c, (n) => nodeName(ds, n));
  const fmt = (x: number) => (mi ? money(x, v.unit) : `${fmtInt(x)}点`);
  const sum = (r: Row[]) => r.reduce((s, x) => s + Number(mi ? x.a : x.q), 0);
  const byH = (r: Row[]) => new Map(r.map((x) => [Number(x.x), Number(mi ? x.a : x.q)]));
  const curName = `${nodeName(ds, sc.node)}・${sc.store < 0 ? '全店' : ds.stores[sc.store] + '店'}・${dText(ds, sc.dates)}`;
  const baseName = !sides ? name
    : c.k === 'node' ? `${nodeName(ds, sides.baseNode)}（同じ店・日付）`
    : c.k === 'store' ? `${name}（同じ日付）`
    : `${name}${sides.baseDates.length ? `：${dText(ds, sides.baseDates)}` : ''}`;
  const head = (
    <div className="cvh">
      <span><b>並べる</b>：今と <b>{name}</b>（{hLabel(sc.hours, ds.hours)}・{mi ? '金額' : '数量'}）</span>
      <button onClick={onChange}>変える</button><button onClick={onOff}>やめる</button>
    </div>
  );
  if (!sides || !sides.base.length) {
    return <section className="ch cv">{head}<p className="gbs">並べる相手に、記録のある日がありません（{baseName}）。0 とは違います</p></section>;
  }
  const d = q.data;
  const A = d ? sum(d.cur) : 0, B = d ? sum(d.base) : 0;
  const hc = d ? byH(d.cur) : new Map<number, number>(), hb = d ? byH(d.base) : new Map<number, number>();
  const mx = Math.max(1e-9, ...sc.hours.map((h) => Math.abs(hc.get(h) ?? 0)), ...sc.hours.map((h) => Math.abs(hb.get(h) ?? 0)));
  const longDiff = c.k === 'dates' && sides.curDays !== sides.baseDays;
  const avg = (t: number, n: number) => dayAvg(t, n).v ?? 0;
  // 長さの違う期間は、合計の差で強い・弱いを言えないので、差と増減率は1日平均（記録のある日あたり）で出す
  const dA = longDiff ? avg(A, sides.curDays) : A, dB = longDiff ? avg(B, sides.baseDays) : B;
  const r = diffRate(dA, dB);
  return (
    <section className="ch cv">
      {head}
      <SqlNote q={q} what="並べる集計" />
      {d && <>
        <div className="cvt">
          <div><span>今</span><b>{fmt(A)}</b><small>{curName}{sides.pairs && !sides.pairs.full ? '（組にできた分）' : ''}</small></div>
          <div><span>相手</span><b>{fmt(B)}</b><small>{baseName}</small></div>
          <div><span>{longDiff ? '1日平均の差' : '差'}</span><b className={dA - dB > 0 ? 'up' : dA - dB < 0 ? 'dn' : ''}>{dA - dB > 0 ? '＋' : dA - dB < 0 ? '−' : '±'}{fmt(Math.abs(dA - dB))}</b><small>増減率 {pct(r, { digits: 1 })}</small></div>
        </div>
        {sides.pairs && !sides.pairs.full && <p className="gbn">{c.k === 'store' ? '両方の店に記録がある日だけで並べています' : '同じ店で両方の日に記録がある組だけで並べています'}（{sides.pairs.want}日のうち{sides.pairs.n}日）</p>}
        {longDiff && <p className="gbn">日数が違います（記録のある日 今 {sides.curDays}日・相手 {sides.baseDays}日）。1日平均：今 {fmt(dA)}・相手 {fmt(dB)}。差と増減率は1日平均で出しています（合計の差は長さの違いを含むため）</p>}
        <div className="cvb" role="img" aria-label={`時台ごとに今と${name}を並べた棒`}>
          {sc.hours.map((h) => {
            const x = hc.get(h) ?? 0, y = hb.get(h) ?? 0;
            return (
              <div key={h} className="cvc">
                <i className={'a' + (x < 0 ? ' neg' : '')} style={{ height: `${(Math.abs(x) / mx) * 100}%` }} />
                <i className={'b' + (y < 0 ? ' neg' : '')} style={{ height: `${(Math.abs(y) / mx) * 100}%` }} />
                <em>{h % 2 ? '' : h >= 24 ? h - 24 : h}</em>
              </div>
            );
          })}
        </div>
        <p className="cvl"><i className="a" />今　<i className="b" />相手（{name}）</p>
        <details className="ctd">
          <summary>表で見る（時台ごと）</summary>
          <table className="ctb">
            <thead><tr><th /><th>今</th><th>相手</th><th>差</th></tr></thead>
            <tbody>
              {sc.hours.map((h) => { const x = hc.get(h) ?? 0, y = hb.get(h) ?? 0; return (
                <tr key={h}><th>{h}時台</th><td>{fmt(x)}</td><td>{fmt(y)}</td><td>{x - y > 0 ? '＋' : x - y < 0 ? '−' : '±'}{fmt(Math.abs(x - y))}</td></tr>
              ); })}
            </tbody>
          </table>
        </details>
      </>}
    </section>
  );
}
