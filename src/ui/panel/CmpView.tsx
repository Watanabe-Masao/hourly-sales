// グラフの「並べる」：今見ているもの（基準）と、並べる相手を、同じ時台・同じ指標で並べる（CA01〜CA09）。
// 並べる相手は共通の設定（表の指定の cmp）。グラフの種類（時間帯・内訳・日別…）を変えても、この欄は残る
import { useMemo } from 'react';
import { useSql } from '../../data/useSql';
import { useApp } from '../../state/store';
import { cmpLabel, cmpSides, parseCmp, SD, sideConds, storeMix, type Sides } from '../../lib/compare';
import { signedAt, signedRange } from './GraphB';
import { diffRate, pct } from '../../lib/metrics';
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
  // 条件は、両方に共通・基準だけ・相手だけに分けて当てる（絞り込みは基準だけ。UI71b-03）
  const cc = sideConds(c, cond);
  const q = useSql(sides ? [sideHoursSql(ds, sides.curNode, sides.cur, sc.hours, cc.cur), sideHoursSql(ds, sides.baseNode, sides.base, sc.hours, cc.base)] : null,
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
  // 記録が無い側は 0 として並べない（記録なし・未取込は 0 円ではない。UI71-02）
  if (!sides || !sides.base.length || !sides.cur.length) {
    const which = !sides || !sides.base.length ? `並べる相手（${baseName}）` : `今の範囲（${curName}）`;
    return <section className="ch cv">{head}<p className="gbs">{which}に、記録のある店×日がありません。0 とは違うので、差は出しません</p></section>;
  }
  // 今の相手の集計が届くまで、前の相手の数字は出さない（名前だけ新しく、数字が前のまま、を作らない。UI71b-02）
  const d = q.fresh ? q.data : null;
  // 長さの違う期間は、上の数字・差・時台ごとの棒と表をすべて1日平均（記録のある日あたり）にそろえる（UI71-01）
  const kA = sides.perDay ? 1 / sides.curDays : 1, kB = sides.perDay ? 1 / sides.baseDays : 1;
  const scale = (m: Map<number, number>, k: number) => new Map([...m].map(([h, x]) => [h, x * k]));
  const A = d ? sum(d.cur) * kA : 0, B = d ? sum(d.base) * kB : 0;
  const hc = d ? scale(byH(d.cur), kA) : new Map<number, number>(), hb = d ? scale(byH(d.base), kB) : new Map<number, number>();
  const rg = signedRange([...sc.hours.map((h) => hc.get(h) ?? 0), ...sc.hours.map((h) => hb.get(h) ?? 0)]);
  const zb = rg.top - rg.bot ? (-rg.bot / (rg.top - rg.bot)) * 100 : 0;
  const mix = storeMix(sides);
  const longDiff = sides.perDay;
  const dA = A, dB = B;
  const r = diffRate(dA, dB);
  const nSD = (x: number[]) => `${new Set(x.map((y) => Math.floor(y / SD))).size}店・${x.length}店×日・${new Set(x.map((y) => y % SD)).size}日`;
  return (
    <section className="ch cv">
      {head}
      <SqlNote q={q} what="並べる集計" />
      {!d ? <p className="mut">並べる相手を集計中…</p> : <>
        <div className="cvt">
          <div><span>今{longDiff ? '（1日平均）' : ''}</span><b>{fmt(A)}</b><small>{curName}{sides.pairs && !sides.pairs.full ? '（組にできた分）' : ''}</small></div>
          <div><span>相手{longDiff ? '（1日平均）' : ''}</span><b>{fmt(B)}</b><small>{baseName}</small></div>
          <div><span>{longDiff ? '1日平均の差' : '差'}</span><b className={dA - dB > 0 ? 'up' : dA - dB < 0 ? 'dn' : ''}>{dA - dB > 0 ? '＋' : dA - dB < 0 ? '−' : '±'}{fmt(Math.abs(dA - dB))}</b><small>増減率 {pct(r, { digits: 1 })}</small></div>
        </div>
        {sides.pairs && !sides.pairs.full && <p className="gbn">{c.k === 'store' ? '両方の店に記録がある日だけで並べています' : '同じ店で両方の日に記録がある組だけで並べています'}（{sides.pairs.want}日のうち{sides.pairs.n}日）</p>}
        <p className="gbn">数えた範囲：今 {nSD(sides.cur)}／相手 {nSD(sides.base)}</p>
        {sc.store < 0 && !mix.same && <p className="gbn neg">記録のある店の顔ぶれが違います（今 {mix.cur}店・相手 {mix.base}店）。全店の数字は、記録のある店の数に左右されます。店をそろえて見るときは、見出しで店を選んでください</p>}
        {c.k === 'node' && cond.sel.some((x) => x.length) && <p className="gbn">絞り込みは今の側だけに当てています（相手は {nodeName(ds, sides.baseNode)} 全体。除外は両方に当てています）</p>}
        {longDiff && <p className="gbn">日数が違うので、上の数字・差・増減率・時台ごとの棒と表は、どれも1日平均（記録のある日あたり）です。合計：今 {fmt(d ? sum(d.cur) : 0)}・相手 {fmt(d ? sum(d.base) : 0)}</p>}
        {sides.part === 'base-in-cur' && <p className="gbn neg">相手（{baseName.replace(/（.*$/, '')}）は今（{c.k === 'store' ? '全店' : nodeName(ds, sc.node)}）の内訳です。別々のものどうしではないので、差は「内訳を除いた残り」です</p>}
        {sides.part === 'cur-in-base' && <p className="gbn neg">今（{nodeName(ds, sc.node)}）は相手（{nodeName(ds, sides.baseNode)}）の内訳です。別々のものどうしではありません</p>}
        <div className="cvb" role="img" aria-label={`時台ごとに今と${name}を並べた棒`}>
          {sc.hours.map((h) => {
            const x = hc.get(h) ?? 0, y = hb.get(h) ?? 0;
            return (
              <div key={h} className="cvc">
                <i className="z" style={{ bottom: `${zb}%` }} />
                <i className={'a' + (x < 0 ? ' neg' : '')} style={signedAt(x, rg.top, rg.bot)} />
                <i className={'b' + (y < 0 ? ' neg' : '')} style={signedAt(y, rg.top, rg.bot)} />
                <em>{h % 2 ? '' : h >= 24 ? h - 24 : h}</em>
              </div>
            );
          })}
        </div>
        <p className="cvl"><i className="a" />今　<i className="b" />相手（{name}）</p>
        <details className="ctd">
          <summary>表で見る（時台ごと）</summary>
          <table className="ctb">
            <thead><tr><th>{longDiff ? '1日平均' : ''}</th><th>今</th><th>相手</th><th>差</th></tr></thead>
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
