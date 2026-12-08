// 並べる（品質基準 v2.0 CA01〜CA06）：今見ているものと、何を並べるかを1か所で選ぶ。
// 日付（前日・前週・前の期間・選んだ期間）・店・同じ階層の項目。選んだものは表・グラフ・日×時間帯で共通（表の指定の cmp）
import { useId, useMemo, useState } from 'react';
import { useApp } from '../state/store';
import { cmpKey, parseCmp, type Cmp } from '../lib/compare';
import { periodLabel, presets } from '../lib/period';
import { selLabel, selOfSpec } from '../lib/datesel';
import { nodeName, siblings, type Node } from '../lib/scope';
import { Shell } from './Shell';

/**
 * 比べる相手の選び方（「比べる」タブの2つ目の段で、選んだ種類の分だけ出す）。only：期間どうし・店どうし・商品どうし。
 * 同じもの同士は選べない（今の期間と同じ期間・今の店・今の項目は出さないか押せない。課題17）
 */
export function CmpPicks({ node, store, period, only, onPick, onFind }: {
  node: Node; store: number; /** 今の期間（同じ期間を相手に選べないように） */ period: string; only: 'date' | 'store' | 'node';
  onPick: (c: Cmp) => void; onFind: () => void;
}) {
  return <CmpSheet node={node} store={store} period={period} only={only} onPick={onPick} onFind={onFind} onClose={() => {}} embed />;
}

export function CmpSheet({ node, store, period, only, embed, onPick, onFind, onClose }: {
  period?: string; only?: 'date' | 'store' | 'node'; embed?: boolean;
  /** 今見ている項目・店 */ node: Node; store: number;
  onPick: (c: Cmp) => void; /** ほかの項目を探して並べる */ onFind: () => void; onClose: () => void;
}) {
  const ds = useApp((s) => s.ds)!;
  const cur = useApp((s) => s.v.cmp);
  const c = parseCmp(cur);
  const titleId = useId();
  // 週（月曜はじまり）：データにある日を週ごとにまとめる
  const weeks = useMemo(() => {
    const m = new Map<string, number[]>();
    ds.dates.forEach((d, i) => {
      const t = new Date(d.ymd + 'T00:00:00'), mon = new Date(t); mon.setDate(t.getDate() - ((t.getDay() + 6) % 7));
      const k = mon.toISOString().slice(0, 10);
      m.set(k, [...(m.get(k) ?? []), i]);
    });
    // 古い順（期間のボタン・カレンダーと同じ並び）
    return [...m.values()];
  }, [ds]);
  // 好きな日付の範囲（はじめ〜おわり。UI71-04）。暦の日で選ぶ（データに無い日も、はじめ・おわりにできる。UI75b-02）
  const cs = c.k === 'dates' ? selOfSpec(ds, { period: c.period, from: 0, to: 0 }) : null;
  const ymds = useMemo(() => {
    const lo = [ds.dates[0]?.ymd, cs?.calendar[0]].filter(Boolean).sort()[0]!, hi = [ds.dates[ds.dates.length - 1]?.ymd, cs?.calendar[cs.calendar.length - 1]].filter(Boolean).sort().reverse()[0]!;
    const out: string[] = [];
    for (let t = Date.parse(lo + 'T00:00:00Z'); t <= Date.parse(hi + 'T00:00:00Z'); t += 864e5) out.push(new Date(t).toISOString().slice(0, 10));
    return out;
  }, [ds, cs?.calendar.join()]); // eslint-disable-line react-hooks/exhaustive-deps
  const have = useMemo(() => new Set(ds.dates.map((d) => d.ymd)), [ds]);
  const lastY = ds.dates[ds.dates.length - 1]?.ymd ?? '', back = (n: number) => ymds[Math.max(0, ymds.indexOf(lastY) - n)];
  // 開いたときは、今の並べる期間（正本の暦）をそのまま出す。少しだけ変えたいときに両方を選び直さなくてよい（UI71b-07）。
  // 1つの範囲なら、そのはじめ・おわり（取得できた日の端ではない）
  const one = cs && !cs.picked && cs.span.length === 1 ? cs.span[0] : null;
  const [ra, setRa] = useState(one?.from ?? back(13)), [rb, setRb] = useState(one?.to ?? back(7));
  // 範囲は暦の日付で持つ（データに無い日も範囲に入る。日の番号で持つと、選んだ日だけと区別できない。UI72b-02）
  const rangeCmp = (): Cmp => ({ k: 'dates', period: `r:${ra <= rb ? ra : rb}:${ra <= rb ? rb : ra}` });
  const ylab = (y: string) => `${+y.slice(5, 7)}/${+y.slice(8, 10)}(${'日月火水木金土'[new Date(y + 'T00:00:00Z').getUTCDay()]})${have.has(y) ? '' : ' 未取込'}`;
  const on = (x: Cmp) => cmpKey(x) === cmpKey(c);
  const btn = (x: Cmp, label: string) => <button key={cmpKey(x)} aria-pressed={on(x)} onClick={() => onPick(x)}>{label}</button>;
  const sib = node[0] >= 0 ? siblings(ds, node).filter((id) => id !== node[1]) : [];
  const show = (k: 'date' | 'store' | 'node') => !only || only === k;
  // 今の期間と同じ期間は相手にできない（自分と自分を比べて ±0 にしない）
  const same = (x: Cmp) => x.k === 'dates' && !!period && x.period === period;
  const dbtn = (x: Cmp, label: string) => <button key={cmpKey(x)} aria-pressed={on(x)} disabled={same(x)} title={same(x) ? '今見ている期間と同じです' : undefined} onClick={() => onPick(x)}>{label}</button>;
  const body = (
      <div className="cmps">
        {show('date') && <>
        <h4>{embed ? 'いまの期間とずらして' : '日付'}</h4>
        <div className="opts">
          {btn({ k: 'rel', mode: 'day' }, '前日')}
          {btn({ k: 'rel', mode: 'wk' }, '前週（同じ曜日）')}
          {btn({ k: 'rel', mode: 'prev' }, '前の期間（同じ日数）')}
        </div>
        <h4>期間を選ぶ<small>長さが違ってもよい（合計と1日平均を出します）</small></h4>
        {cs && <p className="mut">いまの相手：{selLabel(ds, cs)}・対象{cs.calendar.length}日{cs.missing.length ? `（取得${cs.dates.length}日）` : ''}</p>}
        <div className="opts">{presets(ds).filter((p) => p.key !== 'all').map((p) => dbtn({ k: 'dates', period: p.key }, p.label))}</div>
        <div className="opts">{weeks.map((w) => { const mon = new Date(ds.dates[w[0]].ymd + 'T00:00:00Z'); mon.setUTCDate(mon.getUTCDate() - ((mon.getUTCDay() + 6) % 7)); const sun = new Date(mon); sun.setUTCDate(sun.getUTCDate() + 6); const per = `r:${mon.toISOString().slice(0, 10)}:${sun.toISOString().slice(0, 10)}`; return dbtn({ k: 'dates', period: per }, periodLabel(ds, per).replace(/\(.\)/g, '') + '週'); })}</div>
        <div className="cmpr2">
          <label>はじめ<select value={ra} onChange={(e) => setRa(e.target.value)}>{ymds.map((y) => <option key={y} value={y}>{ylab(y)}</option>)}</select></label>
          <label>おわり<select value={rb} onChange={(e) => setRb(e.target.value)}>{ymds.map((y) => <option key={y} value={y}>{ylab(y)}</option>)}</select></label>
          <button aria-pressed={on(rangeCmp())} disabled={same(rangeCmp())} onClick={() => onPick(rangeCmp())}>この日付と比べる</button>
        </div>
        </>}
        {show('store') && <>
        <h4>{embed ? '相手の店' : '店'}</h4>
        <div className="opts">{ds.stores.map((x, i) => (i === store ? null : btn({ k: 'store', store: i }, `${x}店`)))}</div>
        </>}
        {show('node') && <>
        <h4>同じ{node[0] >= 0 ? ['部門', 'ライン', 'クラス', '商品'][node[0]] : '階層'}の中から<small>売れていないものも選べます</small></h4>
        <div className="opts">
          {sib.slice(0, 40).map((id) => btn({ k: 'node', node: [node[0], id] }, ds.levels[node[0]][id][0]))}
          <button onClick={onFind}>ほかを探す…</button>
        </div>
        </>}
        {!embed && c.k !== 'off' && <div className="opts"><button className="danger" onClick={() => onPick({ k: 'off' })}>比べるのをやめる</button></div>}
      </div>
  );
  if (embed) return body;
  return (
    <Shell titleId={titleId} title={<b id={titleId}>比べる</b>} sub={`いま：${nodeName(ds, node)}・${store < 0 ? '全店' : ds.stores[store] + '店'}。店・日付・時間帯はそのままで、比べる相手だけを選びます`} onClose={onClose}>
      {body}
    </Shell>
  );
}
