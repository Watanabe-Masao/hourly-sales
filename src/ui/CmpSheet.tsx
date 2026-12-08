// 並べる（品質基準 v2.0 CA01〜CA06）：今見ているものと、何を並べるかを1か所で選ぶ。
// 日付（前日・前週・前の期間・選んだ期間）・店・同じ階層の項目。選んだものは表・グラフ・日×時間帯で共通（表の指定の cmp）
import { useId, useMemo, useState } from 'react';
import { useApp } from '../state/store';
import { cmpKey, parseCmp, type Cmp } from '../lib/compare';
import { presets } from '../lib/period';
import { selOfSpec } from '../lib/datesel';
import { nodeName, siblings, type Node } from '../lib/scope';
import { Shell } from './Shell';

export function CmpSheet({ node, store, onPick, onFind, onClose }: {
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
    return [...m.values()].reverse();
  }, [ds]);
  // 好きな日付の範囲（はじめ〜おわり。UI71-04）
  const last = ds.dates.length - 1;
  // 開いたときは、今の並べる期間（選んでいれば）をそのまま出す。少しだけ変えたいときに両方を選び直さなくてよい（UI71b-07）
  const curDays = c.k === 'dates' ? selOfSpec(ds, { period: c.period, from: 0, to: 0 }).dates : [];
  const [ra, setRa] = useState(curDays.length ? curDays[0] : Math.max(0, last - 13)), [rb, setRb] = useState(curDays.length ? curDays[curDays.length - 1] : Math.max(0, last - 7));
  // 範囲は暦の日付で持つ（データに無い日も範囲に入る。日の番号で持つと、選んだ日だけと区別できない。UI72b-02）
  const rangeCmp = (): Cmp => { const a = Math.min(ra, rb), b = Math.max(ra, rb); return { k: 'dates', period: `r:${ds.dates[a].ymd}:${ds.dates[b].ymd}` }; };
  const on = (x: Cmp) => cmpKey(x) === cmpKey(c);
  const btn = (x: Cmp, label: string) => <button key={cmpKey(x)} aria-pressed={on(x)} onClick={() => onPick(x)}>{label}</button>;
  const sib = node[0] >= 0 ? siblings(ds, node).filter((id) => id !== node[1]) : [];
  const span = (d: number[]) => `${ds.dates[d[0]].label.replace(/\(.\)/, '')}〜${ds.dates[d[d.length - 1]].label.replace(/\(.\)/, '')}`;
  return (
    <Shell titleId={titleId} title={<b id={titleId}>並べる</b>} sub={`いま：${nodeName(ds, node)}・${store < 0 ? '全店' : ds.stores[store] + '店'}。店・日付・時間帯はそのままで、並べる相手だけを選びます`} onClose={onClose}>
      <div className="cmps">
        <h4>日付</h4>
        <div className="opts">
          {btn({ k: 'rel', mode: 'day' }, '前日')}
          {btn({ k: 'rel', mode: 'wk' }, '前週（同じ曜日）')}
          {btn({ k: 'rel', mode: 'prev' }, '前の期間（同じ日数）')}
        </div>
        <h4>期間を選ぶ<small>長さが違ってもよい（合計と1日平均を出します）</small></h4>
        <div className="opts">{presets(ds).filter((p) => p.key !== 'all').map((p) => btn({ k: 'dates', period: p.key }, p.label))}</div>
        <div className="opts">{weeks.map((w) => { const mon = new Date(ds.dates[w[0]].ymd + 'T00:00:00Z'); mon.setUTCDate(mon.getUTCDate() - ((mon.getUTCDay() + 6) % 7)); const sun = new Date(mon); sun.setUTCDate(sun.getUTCDate() + 6); return btn({ k: 'dates', period: `r:${mon.toISOString().slice(0, 10)}:${sun.toISOString().slice(0, 10)}` }, span(w) + '週'); })}</div>
        <div className="cmpr2">
          <label>はじめ<select value={ra} onChange={(e) => setRa(+e.target.value)}>{ds.dates.map((d, i) => <option key={i} value={i}>{d.label}</option>)}</select></label>
          <label>おわり<select value={rb} onChange={(e) => setRb(+e.target.value)}>{ds.dates.map((d, i) => <option key={i} value={i}>{d.label}</option>)}</select></label>
          <button aria-pressed={on(rangeCmp())} onClick={() => onPick(rangeCmp())}>この日付と並べる</button>
        </div>
        <h4>店</h4>
        <div className="opts">{ds.stores.map((x, i) => (i === store ? null : btn({ k: 'store', store: i }, `${x}店`)))}</div>
        <h4>同じ{node[0] >= 0 ? ['部門', 'ライン', 'クラス', '商品'][node[0]] : '階層'}<small>売れていないものも選べます</small></h4>
        <div className="opts">
          {sib.slice(0, 40).map((id) => btn({ k: 'node', node: [node[0], id] }, ds.levels[node[0]][id][0]))}
          <button onClick={onFind}>ほかを探す…</button>
        </div>
        {c.k !== 'off' && <div className="opts"><button className="danger" onClick={() => onPick({ k: 'off' })}>並べるのをやめる</button></div>}
      </div>
    </Shell>
  );
}
