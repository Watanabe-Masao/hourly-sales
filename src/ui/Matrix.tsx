// 日×時間帯の表（縦：日付、横：時間帯、マス：上段 金額／下段 数量）。マスをタップでグラフと内訳、長押しでプレビュー
import { selLabel } from '../lib/datesel';
import { selPickSub, selSubDates } from '../lib/datesel';
import { useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { useSql } from '../data/useSql';
import { useApp, useCond } from '../state/store';
import { cmpLabel, parseCmp } from '../lib/compare';
import { shownCell } from '../lib/metrics';
import { addTo, zero, type Cell } from '../lib/agg';
import { fmtInt } from '../lib/fmt';
import { ancestors, matrixSql, nodeName, type Node, type Scope } from '../lib/scope';
import { DAY_LABEL, DAY_NOTE, dayState } from '../lib/coverage';
import { Shell } from './Shell';
import { hLabel } from '../lib/period';
import { useLongPress } from './useLongPress';
import { tapRow } from './a11y';
import { useHintOnce } from './hint';

export function Matrix({ sc, mode0, onMode, onClose, onCell, onPeek }: {
  sc: Scope; mode0?: 'day' | 'wd'; /** 見方を変えたら覚えておく（範囲を変えても残す。UI69-07） */ onMode?: (m: 'day' | 'wd') => void; onClose: () => void; onCell: (sc: Scope) => void; onPeek: (sc: Scope) => void;
}) {
  const ds = useApp((s) => s.ds)!;
  const v = useApp((s) => s.v);
  const cond = useCond();
  const set = useApp((s) => s.set);
  const titleId = useId();
  useHintOnce('sh');
  const n: Node = sc.node;
  const q = useSql([matrixSql(ds, n, sc, cond)], ([m]) => {
    const cells = new Map<string, Cell>(), rowT = new Map<number, Cell>(), colT = new Map<number, Cell>(), all = zero();
    for (const r of m) {
      const d = Number(r.d), h = Number(r.x), c: Cell = [Number(r.q), Number(r.a), Number(r.disc), Number(r.dx)];
      cells.set(d + '|' + h, c);
      rowT.set(d, addTo(rowT.get(d) || zero(), c)); colT.set(h, addTo(colT.get(h) || zero(), c)); addTo(all, c);
    }
    return { cells, rowT, colT, all };
  });
  const hs = useMemo(() => (q.data ? [...q.data.colT.keys()].sort((a, b) => a - b) : []), [q.data]);
  const max = useMemo(() => { let m = 0; q.data?.cells.forEach((c) => { if (c[1] > m) m = c[1]; }); return m; }, [q.data]);
  const money = (x: number) => (v.unit === 'k' ? (Math.abs(x) >= 100000 ? fmtInt(x / 1000) : (x / 1000).toFixed(1)) : fmtInt(x));
  const box = useRef<HTMLDivElement>(null);
  // 行のまとめ方：日付ごと／曜日ごと（その曜日の営業日の1日平均）
  const [mode, setMode] = useState<'day' | 'wd'>(mode0 ?? 'day');
  const lp = useLongPress(box, 'td[data-c]', (td) => {
    const dl = td.dataset.ds ? td.dataset.ds.split(',').map(Number) : null, h = td.dataset.h != null ? Number(td.dataset.h) : null;
    const ys = td.dataset.ys ? td.dataset.ys.split(',') : null;
    onPeek({ ...sc, sel: selOf(dl, ys), hours: h != null ? [h] : sc.hours });
  });
  // 開く範囲：曜日の行は、その曜日の対象の日（データに無い日も入る。集計の分母とは別。UI75b-03）。日の行はその日
  const selOf = (dl: number[] | null, ys: string[] | null) => (ys ? selPickSub(ds, sc.sel, ys) : dl ? selSubDates(ds, sc.sel, dl) : sc.sel);
  const tap = (dl: number[] | null, h: number | null, ys: string[] | null = null) => { if (lp.fired()) return; onCell({ ...sc, sel: selOf(dl, ys), hours: h != null ? [h] : sc.hours }); };

  /** dl：このマスの集計の日（記録のある日。null は期間すべて）。n：1日平均にするときの日数。ys：開くときの対象の日（曜日の行） */
  const td = (c: Cell | undefined, heat: boolean, dl: number[] | null, h: number | null, cls = '', n = 1, mx = max, ys: string[] | null = null) => {
    const key = `${dl?.join(',') ?? 'all'}|${h}`;
    if (!c) return <td key={key} className={cls} />;
    // 曜日ごとの1日平均も、共通の計算（合計 ÷ その曜日の日数。metrics.ts の shownCell）
    const cc: Cell = (shownCell(c, n, 'day') ?? [0, 0, 0, 0]) as Cell;
    const x = heat && mx > 0 && cc[1] > 0 ? cc[1] / mx : 0;
    return (
      <td key={key} className={cls} data-c="1" data-ds={dl?.join(',')} data-ys={ys?.join(',')} data-h={h ?? undefined} {...tapRow(() => tap(dl, h, ys))}
        style={x ? { background: `color-mix(in srgb, var(--co) ${Math.round(x * 60)}%, transparent)`, color: x > 0.6 ? '#fff' : undefined } : undefined}>
        {money(cc[1])}<small>{fmtInt(cc[0])}点</small>
      </td>
    );
  };
  const trail = ancestors(ds, n).slice(1).map((a) => nodeName(ds, a)).join(' › ');
  const sub = [trail, `${sc.store < 0 ? '全店' : ds.stores[sc.store] + '店'}・${selLabel(ds, sc.sel)}・${hLabel(sc.hours, ds.hours)}`].filter(Boolean).join('｜');
  return (
    <Shell titleId={titleId} title={<b id={titleId}>{nodeName(ds, n)}</b>} sub={sub} onClose={onClose} busy={q.loading}>
      <div className="seg mxm" role="group" aria-label="行のまとめ方">
        <button aria-pressed={mode === 'day'} onClick={() => { setMode('day'); onMode?.('day'); }}>日付ごと</button>
        <button aria-pressed={mode === 'wd'} onClick={() => { setMode('wd'); onMode?.('wd'); }}>曜日ごと（1日平均）</button>
      </div>
      {v.cmp !== 'off' && <p className="gbn">並べる相手（{cmpLabel(ds, parseCmp(v.cmp), (x) => nodeName(ds, x))}）は、日×時間帯の表では並べません。グラフで並べて見られます（並べる設定はそのまま）</p>}
      <div className="mxu">
        <span>上段：金額（{v.unit === 'k' ? '千円' : '円'}）／下段：数量　マスをタップでグラフ、長押しでプレビュー</span>
        <span className="seg">{(['k', 'y'] as const).map((u) => <button key={u} aria-pressed={v.unit === u} onClick={() => set({ unit: u })}>{u === 'k' ? '千円' : '円'}</button>)}</span>
      </div>
      {q.error && <p className="err">集計できませんでした：{q.error}</p>}
      <div className="mx" ref={box}>
      {q.data && (!hs.length ? <p className="son">この条件では売上がありません</p> : (
          <table>
            <thead><tr><th>{mode === 'wd' ? '曜日' : '日付'}</th><th>{mode === 'wd' ? '1日平均' : '合計'}</th>{hs.map((h) => <th key={h}>{h >= 24 ? `翌${h - 24}時` : `${h}時`}</th>)}</tr></thead>
            {mode === 'day' ? (
            <tbody>
              <tr className="mt"><th>計</th>{td(q.data.all, false, null, null, 't')}{hs.map((h) => td(q.data!.colT.get(h), false, null, h))}</tr>
              {sc.sel.dates.map((d) => { const st = dayState(ds, sc.store, d); return st !== 'rec'
                // 店の明細が無い日：休業か、売上が無かったか、取り込んでいないかは、明細だけでは分からない（「休」とは言わない）
                ? <tr key={d}><th>{ds.dates[d].label}</th><td className="off" colSpan={hs.length + 1}>{DAY_LABEL[st]}</td></tr>
                : <tr key={d}><th>{ds.dates[d].label}</th>{q.data!.rowT.has(d) ? td(q.data!.rowT.get(d), false, [d], null, 't') : <td className="t z">0</td>}{hs.map((h) => td(q.data!.cells.get(d + '|' + h), true, [d], h))}</tr>; })}
            </tbody>
            ) : <WdBody ds={ds} dates={sc.sel.dates} cal={sc.sel.calendar} data={q.data} hs={hs} td={td} rec={(d) => dayState(ds, sc.store, d) === 'rec'} />}
          </table>
      ))}
      </div>
      {mode === 'day' ? <p className="mut mxn">{DAY_NOTE}</p> : <p className="mut mxn">1日平均＝その曜日の、店の明細がある日（記録のある日）の数で割る。売れなかった日も分母に入れる（売れた日だけで割ると、たまにしか売れない商品の平均が高く出るため）。</p>}
    </Shell>
  );
}

const WDN = ['日', '月', '火', '水', '木', '金', '土'];
/**
 * 曜日ごと（月〜日）：その曜日の1日平均。分母は、店の明細がある日（記録のある日）。その項目が売れなかった日も入れる
 * （前は、その項目が売れた日だけで割っていた。たまにしか売れない商品ほど平均が高く出る。レビュー R06）。マスをタップでその曜日の日をまとめたグラフ
 */
function WdBody({ ds, dates, cal, data, hs, td, rec }: {
  ds: { dates: { ymd: string }[] }; dates: number[]; /** 分析の範囲（暦の日） */ cal: string[];
  data: { cells: Map<string, Cell>; rowT: Map<number, Cell> }; hs: number[];
  td: (c: Cell | undefined, heat: boolean, dl: number[] | null, h: number | null, cls?: string, n?: number, mx?: number, ys?: string[] | null) => ReactNode;
  /** 店の明細がある日か */ rec: (d: number) => boolean;
}) {
  const rows = [1, 2, 3, 4, 5, 6, 0].map((w) => {
    // 対象（ys）：分析の範囲のうち、その曜日の日（未取込も入る）。集計（dl）：そのうち記録のある日（1日平均の分母）。INV-D05
    const ys = cal.filter((y) => new Date(y + 'T00:00:00').getDay() === w);
    const dl = dates.filter((d) => new Date(ds.dates[d].ymd + 'T00:00:00').getDay() === w && rec(d));
    const sold = dl.filter((d) => data.rowT.has(d)).length;
    const sum = (h: number | null) => { const t = zero(); dl.forEach((d) => { const c = h == null ? data.rowT.get(d) : data.cells.get(d + '|' + h); if (c) addTo(t, c); }); return t; };
    return { w, ys, dl, sold, tot: sum(null), byH: new Map(hs.map((h) => [h, sum(h)])) };
  }).filter((r) => r.dl.length);
  const mx = Math.max(1, ...rows.flatMap((r) => hs.map((h) => r.byH.get(h)![1] / r.dl.length)));
  return (
    <tbody>
      {rows.map((r) => (
        <tr key={r.w}>
          <th className={r.w === 0 ? 'su' : r.w === 6 ? 'sa' : ''}>{WDN[r.w]}曜<small>{r.ys.length}日{r.dl.length < r.ys.length ? `（記録${r.dl.length}日）` : ''}{r.sold < r.dl.length ? `（売れた${r.sold}日）` : ''}</small></th>
          {td(r.tot, false, r.dl, null, 't', r.dl.length, undefined, r.ys)}
          {hs.map((h) => td(r.byH.get(h), true, r.dl, h, '', r.dl.length, mx, r.ys))}
        </tr>
      ))}
    </tbody>
  );
}
