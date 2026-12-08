// 「比べる」タブ：何と何を比べるかを先に決め（1）、2つを1か所で選び（2）、答えを先に出す（3）。
// 比べる相手は表・グラフと共通の設定（v.cmp）。ここで選ぶと、表の差の欄・グラフの比べる欄も同じ相手になる。
// 範囲の帯（店・期間・時間帯）とは別の入口にする（範囲を絞ることと、何かと比べることを混ぜない）
import { useEffect, useRef } from 'react';
import { useApp, useCond } from '../state/store';
import { parseCmp, cmpLabel, type Cmp } from '../lib/compare';
import { nodeName, type Node, type Scope } from '../lib/scope';
import { selLabel } from '../lib/datesel';
import { hLabel } from '../lib/period';
import { CmpView } from './panel/CmpView';
import { CmpList } from './CmpList';
import { CmpLast } from './CmpLast';
import type { Base } from './useTable';

export type Kind = 'date' | 'store' | 'node';
const KIND: [Kind, string, string][] = [
  ['date', '期間どうし', '同じ店・同じ商品で、2つの期間'],
  ['store', '店どうし', '同じ期間・同じ商品で、2つの店'],
  ['node', '商品どうし', '同じ店・同じ期間で、2つの部門や商品'],
];
export const kindOf = (c: Cmp): Kind | null => (c.k === 'rel' || c.k === 'dates' ? 'date' : c.k === 'store' ? 'store' : c.k === 'node' ? 'node' : null);

export function CmpPage({ sc, view, kind, setKind, base, level, minLevel, onLevel, onDrill, onPick, onOpenB }: {
  minLevel: number; onLevel: (l: number) => void;
  /** B の選び方を開く（期間＝暦・店＝店の一覧・商品＝探す。見出しの B と同じ） */ onOpenB: (k: Kind) => void;
  /** 見方（下の切り替え）：表＝行ごとの一覧、グラフ＝A・B の棒、時間帯＝時台ごとの A・B・差 */ view: 'table' | 'graph' | 'mx';
  /** 行ごとの比べた集計（表の比べる欄と同じ）。集計中・項目どうしは null */ base: Base; /** 表の行の階層 */ level: number | null; onDrill: (id: number) => void;
  /** 選んでいる種類（見出しの A・B と共有するので、外で持つ） */ kind: Kind | null; setKind: (k: Kind | null) => void;
  /** 今見ている範囲（A の側） */ sc: Scope;
  onPick: (c: Cmp) => void;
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
  const name = c.k === 'off' ? null : cmpLabel(ds, c, (n) => nodeName(ds, n));
  /** B まで選び終えたか（選んでいる種類と比べる相手の種類が同じ） */
  const chosen = c.k !== 'off' && kindOf(c) === k;
  const setupBody = (
    <>
      <section className="cps">
        <h3>何と何を比べますか</h3>
        <div className="cpk" role="group" aria-label="比べる種類">
          {KIND.map(([x, t, d]) => <button key={x} aria-pressed={k === x} onClick={() => { setKind(x); if (!(c.k !== 'off' && kindOf(c) === x)) onOpenB(x); }}><b>{t}</b><small>{d}</small></button>)}
        </div>
        <p className="mut">すぐ比べる：
          <button className="lk" onClick={() => { setKind('date'); onPick({ k: 'rel', mode: 'day' }); }}>前日</button>
          <button className="lk" onClick={() => { setKind('date'); onPick({ k: 'rel', mode: 'wk' }); }}>前週</button>
          <button className="lk" onClick={() => { setKind('date'); onPick({ k: 'rel', mode: 'prev' }); }}>前の期間</button>
        </p>
      </section>
      {/* B は見出しの B から選ぶ（2つを選ぶ段は置かない。同じ選び方を2か所に置かない）。そろえる条件だけここに書く */}
      {k && (
        <p className="mut cpnote">
          {chosen ? '' : <><b className="cpb">B</b>を上の帯から選んでください（A と同じものは選べません）。</>}
          そろえる条件：{k === 'date' ? `${nodeName(ds, node)}・${storeTxt}・${hLabel(sc.hours, ds.hours)}` : k === 'store' ? `${nodeName(ds, node)}・${selLabel(ds, sc.sel)}・${hLabel(sc.hours, ds.hours)}` : `${storeTxt}・${selLabel(ds, sc.sel)}・${hLabel(sc.hours, ds.hours)}`}
        </p>
      )}
    </>
  );
  return (
    <div className="cpg">
      {/* 比べ方（何と何を。B は見出しから）。選び終えたら、たたんで答えを上に出す（見出しの A・B からも変えられる） */}
      {chosen ? (
        <details className="cps cpset">
          <summary>比べ方：{KIND.find(([x]) => x === k)?.[1]}（A：{k === 'date' ? selLabel(ds, sc.sel) : k === 'store' ? storeTxt : nodeName(ds, node)}／B：{name}）　変える</summary>
          {setupBody}
        </details>
      ) : setupBody}
      {chosen && (
        <section className="cps" ref={res}>
          {view === 'table' && c.k !== 'node' && (
            <>
              <h3>{KIND.find(([x]) => x === k)?.[1]}の中身{base?.sides.perDay ? <small>日数が違うので1日平均</small> : null}</h3>
              {/* D3 の比較画面と同じ、行ごとの A・B・対比・率・差 */}
              {base && level != null ? <CmpList cur={base.cur} base={base.rows} curTot={base.ctot} baseTot={base.tot} level={level} minLevel={minLevel} onLevel={onLevel} aName={selLabel(ds, sc.sel) + (sc.store < 0 ? '・全店' : `・${ds.stores[sc.store]}店`)} bName={name ?? ''} onDrill={onDrill} /> : <p className="mut">集計中…</p>}
            </>
          )}
          {/* 項目どうしは中身が別々なので、表でも A・B の数字と棒で見る */}
          {(view === 'graph' || (view === 'table' && c.k === 'node')) && <CmpView sc={sc} cond={cond} mi={mi as 0 | 1} onOff={() => { setKind(null); onPick({ k: 'off' }); }} />}
          {view === 'mx' && <CmpView sc={sc} cond={cond} mi={mi as 0 | 1} hourOnly onOff={() => { setKind(null); onPick({ k: 'off' }); }} />}
          {/* 売り切れ：最後に売れた時台を A・B で並べる（項目どうしは中身が別々なので出さない） */}
          {view === 'mx' && c.k !== 'node' && base && level != null && <CmpLast sides={base.sides} level={level} />}
        </section>
      )}
    </div>
  );
}
