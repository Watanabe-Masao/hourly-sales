// 比べた結果の一覧（D3 の比較画面をスマホの縦に直したもの）。
//  上：対比の5段階ごとの件数（押すとその段階だけに絞る）
//  中：1行ずつ 名前・B→A・対比・率・差（動いた額の大きい順）。行を押すと、数量と平均単価の A・B・率を開く（D3 では横に並ぶ列）
//  下：A だけ・B だけに記録のある行
import { useState } from 'react';
import { useApp, LV } from '../state/store';
import { BANDS, bandOf, cmpLines, SORT_LABEL, type Band, type CmpLine, type CmpSort } from '../lib/cmplist';

const MAX = 30;
import { cmpVal, type Cell } from '../lib/agg';
import { SMALL_QTY, SMALL_SHARE } from '../lib/claims';
import { money, fmtQty } from '../lib/fmt';

export function CmpList({ cur, base, curTot, baseTot, level, aName, bName, onDrill }: {
  /** 全体の合計（A は B とそろえた店・日の分。表の差の列と同じ） */ curTot: Cell; baseTot: Cell;
  /** A（今）・B（相手）の行ごとの集計（表の比べる欄と同じ useCompare の結果） */ cur: Map<number, Cell>; base: Map<number, Cell>;
  /** 行の階層 */ level: number; aName: string; bName: string;
  /** 行の中へ（その中で同じように比べる） */ onDrill?: (id: number) => void;
}) {
  const ds = useApp((s) => s.ds)!;
  const v = useApp((s) => s.v);
  const [band, setBand] = useState<Band | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  // 並べ方：伸びた額（トップ）・落ちた額（ワースト）・伸び率・落ち率。順位を付けて上から MAX 件（もっと見るで増やす）
  const [sort, setSort] = useState<CmpSort>('up');
  const [more, setMore] = useState(1);
  const lines = cmpLines(cur, base, v.metric, sort, [curTot, baseTot]);
  const both = lines.filter((x) => !x.only), nSmall = both.filter((x) => x.small).length, onlyA = lines.filter((x) => x.only === 'a'), onlyB = lines.filter((x) => x.only === 'b');
  const count = (k: Band) => both.filter((x) => x.band === k).length;
  const all = band ? both.filter((x) => x.band === band) : both;
  const shown = all.slice(0, MAX * more);
  const amt = v.metric !== 'q' && v.metric !== 'p';
  const fmt = (x: number | null) => (x == null ? '—' : amt ? money(x, v.unit) : v.metric === 'p' ? `${Math.round(x).toLocaleString()}円` : `${fmtQty(x)}点`);
  const sg = (x: number) => (x > 0 ? '＋' : x < 0 ? '−' : '±');
  const name = (id: number) => ds.levels[level]?.[id]?.[0] ?? '?';
  const mark = (b: Band | null) => BANDS.find((x) => x.k === b)?.mark ?? '';
  const row = (x: CmpLine, n?: number) => {
    const d = x.v.diff.v, r = x.v.rate.v, on = open === x.id;
    const q = cmpVal(x.a, x.b, 'q'), p = cmpVal(x.a, x.b, 'p');
    const rt = (m: number | null) => (m == null ? '—' : `${Math.round((1 + m) * 1000) / 10}%`);
    return (
      <li key={x.id} className={'cl' + (on ? ' on' : '')}>
        <button className="clr" aria-expanded={on} onClick={() => setOpen(on ? null : x.id)}>
          {n != null && <span className="clrk">{n + 1}</span>}
          <span className={'clb b-' + (x.band ?? 'na')} aria-label={x.small ? '少なくて決められない' : x.band ? BANDS.find((b) => b.k === x.band)!.label : '対比なし'}>{x.only ? '' : x.small ? '—' : mark(x.band)}</span>
          <span className="cln">{name(x.id)}<small>{x.only === 'a' ? `${fmt(x.v.cur.v)}（Bは記録なし）` : x.only === 'b' ? `Bは ${fmt(x.v.base.v)}（Aは記録なし）` : `${fmt(x.v.base.v)} → ${fmt(x.v.cur.v)}`}</small></span>
          {!x.only && <span className="cld"><b className={d == null ? '' : d > 0 ? 'up' : d < 0 ? 'dn' : ''}>{d == null ? '—' : `${sg(d)}${fmt(Math.abs(d))}`}</b><small>{rt(r)}</small></span>}
        </button>
        {on && (
          <div className="clx">
            <table className="ctb">
              <thead><tr><th /><th>B</th><th>A</th><th>対比</th></tr></thead>
              <tbody>
                <tr><th>金額</th><td>{money(x.b?.[1] ?? 0, v.unit)}</td><td>{money(x.a?.[1] ?? 0, v.unit)}</td><td>{rt(cmpVal(x.a, x.b, 'a').rate.v)}</td></tr>
                <tr><th>数量</th><td>{fmtQty(x.b?.[0] ?? 0)}点</td><td>{fmtQty(x.a?.[0] ?? 0)}点</td><td>{rt(q.rate.v)}</td></tr>
                <tr><th>平均単価</th><td>{p.base.v == null ? '—' : `${Math.round(p.base.v).toLocaleString()}円`}</td><td>{p.cur.v == null ? '—' : `${Math.round(p.cur.v).toLocaleString()}円`}</td><td>{rt(p.rate.v)}</td></tr>
              </tbody>
            </table>
            {onDrill && level < 3 && <button className="link" onClick={() => onDrill(x.id)}>{name(x.id)}の中を比べる ›</button>}
          </div>
        )}
      </li>
    );
  };
  return (
    <div className="cml">
      <p className="mut">A：{aName}　B：{bName}・{LV[level]}ごと・{amt ? '金額' : v.metric === 'p' ? '単価' : '数量'}</p>
      {/* 全体の合計：行の差を読む前に、全体で伸びたか落ちたかを先に出す（答えを先に） */}
      {(() => { const t = cmpVal(curTot, baseTot, v.metric), d = t.diff.v, r = t.rate.v, b = bandOf(r); return (
        <div className="cltot"><div className="clr" role="group" aria-label="全体の合計">
          <span className={'clb b-' + (b ?? 'na')}>{mark(b)}</span>
          <span className="cln">全体<small>{fmt(t.base.v)} → {fmt(t.cur.v)}</small></span>
          <span className="cld"><b className={d == null ? '' : d > 0 ? 'up' : d < 0 ? 'dn' : ''}>{d == null ? '—' : `${sg(d)}${fmt(Math.abs(d))}`}</b><small>{r == null ? '—' : `${Math.round((1 + r) * 1000) / 10}%`}</small></span>
        </div></div>
      ); })()}
      {/* 対比の5段階の件数。押すとその段階だけ（もう一度押すと全部） */}
      {nSmall > 0 && <p className="mut clsm">— ＝少なくて決められない {nSmall}件（どちらかで{SMALL_QTY}点未満か、全体の{SMALL_SHARE * 100}%未満）。段階に数えず、率の並びでは最後</p>}
      <div className="clbs" role="group" aria-label="対比の段階で絞る">
        {BANDS.map((b) => (
          <button key={b.k} aria-pressed={band === b.k} disabled={!count(b.k)} onClick={() => setBand(band === b.k ? null : b.k)}>
            <span className={'clb b-' + b.k}>{b.mark}</span><b>{count(b.k)}</b><small>{b.label}</small>
          </button>
        ))}
      </div>
      {/* 段階で絞っているときは、そう書いて外す手を置く（同じ段階をもう一度押しても外れる） */}
      {band && <p className="clbon"><span>{BANDS.find((b) => b.k === band)!.mark} {BANDS.find((b) => b.k === band)!.label}だけ（{all.length}件）</span><button className="link" onClick={() => { setBand(null); setMore(1); }}>すべてに戻す</button></p>}
      {/* 並べ方（トップ・ワースト）。今の範囲の中の全部から順位を付ける。行の段（ライン・クラス・商品）は上の条件の1行で選ぶ */}
      <div className="seg" role="group" aria-label="並べ方">
        {SORT_LABEL.map(([k, l]) => <button key={k} aria-pressed={sort === k} onClick={() => { setSort(k); setMore(1); setOpen(null); }}>{l}</button>)}
      </div>
      <ul className="cll">{shown.map((x, n) => row(x, n))}</ul>
      {all.length > shown.length && <button className="link clmore" onClick={() => setMore((m) => m + 1)}>もっと見る（{shown.length}/{all.length}）</button>}
      {!shown.length && <p className="mut">この段階の{LV[level]}はありません</p>}
      {!band && onlyA.length > 0 && <><h4>A だけで売れた {onlyA.length}</h4><ul className="cll">{onlyA.map(row)}</ul></>}
      {!band && onlyB.length > 0 && <><h4>B だけで売れた {onlyB.length}</h4><ul className="cll">{onlyB.map(row)}</ul></>}
    </div>
  );
}
