// 日×時間帯の表（縦：日付、横：時間帯、マス：上段 金額／下段 数量）。マスをタップでグラフと内訳、長押しでプレビュー
import { useId, useMemo, useRef } from 'react';
import { useSql } from '../data/useSql';
import { useApp } from '../state/store';
import { addTo, zero, type Cell } from '../lib/agg';
import { fmtInt } from '../lib/fmt';
import { ancestors, matrixSql, nodeName, openDaysSql, type Node, type Scope } from '../lib/scope';
import { Shell } from './Shell';
import { dText, hLabel } from '../lib/period';
import { useLongPress } from './useLongPress';
import { tapRow } from './a11y';
import { useHintOnce } from './hint';

export function Matrix({ sc, onClose, onCell, onPeek }: {
  sc: Scope; onClose: () => void; onCell: (sc: Scope) => void; onPeek: (sc: Scope) => void;
}) {
  const ds = useApp((s) => s.ds)!;
  const v = useApp((s) => s.v);
  const set = useApp((s) => s.set);
  const titleId = useId();
  useHintOnce('sh');
  const n: Node = sc.node;
  const q = useSql([matrixSql(ds, n, sc, v.ex), ...(sc.store >= 0 ? [openDaysSql(sc.store, sc.dates)] : [])], ([m, o]) => {
    const cells = new Map<string, Cell>(), rowT = new Map<number, Cell>(), colT = new Map<number, Cell>(), all = zero();
    for (const r of m) {
      const d = Number(r.d), h = Number(r.x), c: Cell = [Number(r.q), Number(r.a), Number(r.disc), Number(r.dx)];
      cells.set(d + '|' + h, c);
      rowT.set(d, addTo(rowT.get(d) || zero(), c)); colT.set(h, addTo(colT.get(h) || zero(), c)); addTo(all, c);
    }
    return { cells, rowT, colT, all, open: o ? new Set(o.map((r) => Number(r.d))) : null };
  });
  const hs = useMemo(() => (q.data ? [...q.data.colT.keys()].sort((a, b) => a - b) : []), [q.data]);
  const max = useMemo(() => { let m = 0; q.data?.cells.forEach((c) => { if (c[1] > m) m = c[1]; }); return m; }, [q.data]);
  const money = (x: number) => (v.unit === 'k' ? (Math.abs(x) >= 100000 ? fmtInt(x / 1000) : (x / 1000).toFixed(1)) : fmtInt(x));
  const box = useRef<HTMLDivElement>(null);
  const lp = useLongPress(box, 'td[data-c]', (td) => {
    const d = td.dataset.d != null ? Number(td.dataset.d) : null, h = td.dataset.h != null ? Number(td.dataset.h) : null;
    onPeek({ ...sc, dates: d != null ? [d] : sc.dates, hours: h != null ? [h] : sc.hours });
  });
  const tap = (d: number | null, h: number | null) => { if (lp.fired()) return; onCell({ ...sc, dates: d != null ? [d] : sc.dates, hours: h != null ? [h] : sc.hours }); };

  const td = (c: Cell | undefined, heat: boolean, d: number | null, h: number | null, cls = '') => {
    if (!c) return <td key={`${d}|${h}`} className={cls} />;
    const x = heat && max > 0 && c[1] > 0 ? c[1] / max : 0;
    return (
      <td key={`${d}|${h}`} className={cls} data-c="1" data-d={d ?? undefined} data-h={h ?? undefined} {...tapRow(() => tap(d, h))}
        style={x ? { background: `color-mix(in srgb, var(--co) ${Math.round(x * 60)}%, transparent)`, color: x > 0.6 ? '#fff' : undefined } : undefined}>
        {money(c[1])}<small>{fmtInt(c[0])}点</small>
      </td>
    );
  };
  const trail = ancestors(ds, n).slice(1).map((a) => nodeName(ds, a)).join(' › ');
  const sub = [trail, `${sc.store < 0 ? '全店' : ds.stores[sc.store] + '店'}・${dText(ds, sc.dates)}・${hLabel(sc.hours, ds.hours)}`].filter(Boolean).join('｜');
  return (
    <Shell titleId={titleId} title={<b id={titleId}>{nodeName(ds, n)}</b>} sub={sub} onClose={onClose} busy={q.loading}>
      <div className="mxu">
        <span>上段：金額（{v.unit === 'k' ? '千円' : '円'}）／下段：数量　マスをタップでグラフ、長押しでプレビュー</span>
        <span className="seg">{(['k', 'y'] as const).map((u) => <button key={u} aria-pressed={v.unit === u} onClick={() => set({ unit: u })}>{u === 'k' ? '千円' : '円'}</button>)}</span>
      </div>
      {q.error && <p className="err">集計できませんでした：{q.error}</p>}
      <div className="mx" ref={box}>
      {q.data && (!hs.length ? <p className="son">この条件では売上がありません</p> : (
          <table>
            <thead><tr><th>日付</th><th>合計</th>{hs.map((h) => <th key={h}>{h}時</th>)}</tr></thead>
            <tbody>
              <tr className="mt"><th>計</th>{td(q.data.all, false, null, null, 't')}{hs.map((h) => td(q.data!.colT.get(h), false, null, h))}</tr>
              {sc.dates.map((d) => (q.data!.open && !q.data!.open.has(d)
                ? <tr key={d}><th>{ds.dates[d].label}</th><td className="off" colSpan={hs.length + 1}>休</td></tr>
                : <tr key={d}><th>{ds.dates[d].label}</th>{td(q.data!.rowT.get(d), false, d, null, 't')}{hs.map((h) => td(q.data!.cells.get(d + '|' + h), true, d, h))}</tr>))}
            </tbody>
          </table>
      ))}
      </div>
    </Shell>
  );
}
