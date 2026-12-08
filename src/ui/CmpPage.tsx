// 「比べる」タブ：何と何を比べるかを先に決め（1）、2つを1か所で選び（2）、答えを先に出す（3）。
// 比べる相手は表・グラフと共通の設定（v.cmp）。ここで選ぶと、表の差の欄・グラフの比べる欄も同じ相手になる。
// 範囲の帯（店・期間・時間帯）とは別の入口にする（範囲を絞ることと、何かと比べることを混ぜない）
import { useEffect, useRef } from 'react';
import { useApp, useCond } from '../state/store';
import { parseCmp, cmpLabel, type Cmp } from '../lib/compare';
import { nodeName, type Node, type Scope } from '../lib/scope';
import { selLabel } from '../lib/datesel';
import { hLabel } from '../lib/period';
import { CmpPicks } from './CmpSheet';
import { CmpView } from './panel/CmpView';

export type Kind = 'date' | 'store' | 'node';
const KIND: [Kind, string, string][] = [
  ['date', '期間どうし', '同じ店・同じ商品で、2つの期間'],
  ['store', '店どうし', '同じ期間・同じ商品で、2つの店'],
  ['node', '商品どうし', '同じ店・同じ期間で、2つの部門や商品'],
];
export const kindOf = (c: Cmp): Kind | null => (c.k === 'rel' || c.k === 'dates' ? 'date' : c.k === 'store' ? 'store' : c.k === 'node' ? 'node' : null);

export function CmpPage({ sc, kind, setKind, onPick, onFind, onStore, onTable }: {
  /** 選んでいる種類（見出しの A・B と共有するので、外で持つ） */ kind: Kind | null; setKind: (k: Kind | null) => void;
  /** 今見ている範囲（A の側） */ sc: Scope;
  onPick: (c: Cmp) => void; onFind: () => void;
  /** A の店を替える（店どうしのとき） */ onStore: (i: number) => void;
  /** 中身の差を表で見る（dir：a＝下がった順、d＝伸びた順） */ onTable: (dir: 'a' | 'd') => void;
}) {
  const ds = useApp((s) => s.ds)!;
  const v = useApp((s) => s.v);
  const cond = useCond();
  const c = parseCmp(v.cmp);
  const k = kind ?? kindOf(c);
  // B を選んだら、答え（3 結果）まで送る（選んだあと下に何が起きたかを探させない）
  const res = useRef<HTMLElement>(null), first = useRef(true);
  useEffect(() => { if (first.current) { first.current = false; return; } if (v.cmp !== 'off') res.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' }); }, [v.cmp]);
  const mi = v.metric === 'q' ? 0 : 1;
  const node: Node = sc.node;
  const storeTxt = sc.store < 0 ? '全店' : ds.stores[sc.store] + '店';
  const aTxt = `${nodeName(ds, node)}・${storeTxt}・${selLabel(ds, sc.sel)}・${hLabel(sc.hours, ds.hours)}`;
  const name = c.k === 'off' ? null : cmpLabel(ds, c, (n) => nodeName(ds, n));
  return (
    <div className="cpg">
      <section className="cps">
        <h3><i>1</i>何と何を比べますか</h3>
        <div className="cpk" role="group" aria-label="比べる種類">
          {KIND.map(([x, t, d]) => <button key={x} aria-pressed={k === x} onClick={() => setKind(x)}><b>{t}</b><small>{d}</small></button>)}
        </div>
        <p className="mut">すぐ比べる：
          <button className="lk" onClick={() => { setKind('date'); onPick({ k: 'rel', mode: 'day' }); }}>前日</button>
          <button className="lk" onClick={() => { setKind('date'); onPick({ k: 'rel', mode: 'wk' }); }}>前週</button>
          <button className="lk" onClick={() => { setKind('date'); onPick({ k: 'rel', mode: 'prev' }); }}>前の期間</button>
        </p>
      </section>
      {k && (
        <section className="cps">
          <h3><i>2</i>2つを選ぶ</h3>
          <div className="cpab">
            <p><b className="cpa">A</b>{k === 'date' ? `今の期間：${selLabel(ds, sc.sel)}` : k === 'store' ? `今の店：${storeTxt}` : `今の項目：${nodeName(ds, node)}`}</p>
            {k === 'store' && (
              <div className="opts" role="group" aria-label="A の店">
                {[-1, ...ds.stores.map((_, i) => i)].map((i) => <button key={i} aria-pressed={sc.store === i} onClick={() => onStore(i)}>{i < 0 ? '全店' : ds.stores[i] + '店'}</button>)}
              </div>
            )}
            <p className="mut">そろえる条件：{k === 'date' ? `${nodeName(ds, node)}・${storeTxt}・${hLabel(sc.hours, ds.hours)}` : k === 'store' ? `${nodeName(ds, node)}・${selLabel(ds, sc.sel)}・${hLabel(sc.hours, ds.hours)}` : `${storeTxt}・${selLabel(ds, sc.sel)}・${hLabel(sc.hours, ds.hours)}`}（変えるときは上の帯から）</p>
            <p><b className="cpb">B</b>{name && kindOf(c) === k ? name : <span className="mut">下から選んでください（A と同じものは選べません）</span>}</p>
          </div>
          <CmpPicks node={node} store={sc.store} period={v.period} only={k} noRel onPick={onPick} onFind={onFind} />
        </section>
      )}
      {c.k !== 'off' && (
        <section className="cps" ref={res}>
          <h3><i>3</i>結果</h3>
          <p className="mut">A：{aTxt}</p>
          <CmpView sc={sc} cond={cond} mi={mi as 0 | 1} onOff={() => { setKind(null); onPick({ k: 'off' }); }} />
          <h4>中身の差</h4>
          <div className="opts">
            <button onClick={() => onTable('a')}>下がった順に表で見る</button>
            <button onClick={() => onTable('d')}>伸びた順に表で見る</button>
          </div>
        </section>
      )}
    </div>
  );
}
