// 推移：②日付と同じ長さ・同じ曜日の並びの期間を、週の単位でさかのぼって並べ、まずグラフで見せる（表にも切り替えられる）。
// 対比（⑦比較：前週比など）とは別の機能。範囲・条件・主は表と同じ（≡ の指定に合わせて出し直す）
import { useMemo, useState } from 'react';
import { useApp, rowLevel, LV, type View } from '../../state/store';
import { useSql } from '../../data/useSql';
import { tableSql, shapeTable, metricVal, type TableData } from '../../lib/agg';
import { trendBlocks } from '../../lib/period';
import { cellMain, metricLabel, unitLabel } from '../../lib/fmt';
import { rankColors } from '../SalesTable';
import { Shell } from '../Shell';
import { SqlNote } from '../SqlNote';
import { EChart } from '../EChart';
import { C } from './charts';

const TOPN = 6;

export function Trend({ onClose, onBlock }: { onClose: () => void; onBlock: (dates: number[]) => void }) {
  const ds = useApp((s) => s.ds)!;
  const v0 = useApp((s) => s.v);
  const v: View = useMemo(() => ({ ...v0, axis: 'trend' as const, metric: v0.metric === 'l' ? 'a' : v0.metric }), [v0]);
  const blocks = useMemo(() => trendBlocks(ds, v), [ds, v]);
  const [mode, setMode] = useState<'g' | 't'>('g');
  const q = useSql([tableSql(ds, v)], ([r]) => shapeTable(ds, v, r as unknown as Parameters<typeof shapeTable>[2]), [ds, v]);
  const t: TableData | null = q.data ?? null;
  const lab = (k: number) => { const d = blocks.find((b) => b.k === k)?.dates ?? []; const a = ds.dates[d[0]]?.label ?? '', b = ds.dates[d[d.length - 1]]?.label ?? ''; return d.length > 1 ? `${a.replace(/\(.\)$/, '')}〜${b.replace(/\(.\)$/, '')}` : a; };
  // 行：今の期間（0）の多い順に上位を色分けし、残りは「ほか」にまとめる（足せる指標だけ積み上げ。単価は線）
  const add = v.metric !== 'p';
  const rows = useMemo(() => (t ? [...t.rows].filter((r) => !r.ex).sort((a, b) => (metricVal(b.t, v.metric) ?? 0) - (metricVal(a.t, v.metric) ?? 0)) : []), [t, v.metric]);
  const colors = useMemo(() => (t ? rankColors(t.rows, t.level, ds) : new Map<number, string>()), [t, ds]);
  const opt = useMemo(() => {
    if (!t) return null;
    const ks = t.colKeys, top = rows.slice(0, TOPN), rest = rows.slice(TOPN);
    const val = (c: Parameters<typeof metricVal>[0] | undefined) => (c ? metricVal(c, v.metric) ?? 0 : 0);
    const scale = v.metric === 'a' || v.metric === 'd' ? (v.unit === 'k' ? 1000 : 1) : 1;
    const series = top.map((r) => ({
      name: ds.levels[t.level][r.id][0], type: add ? 'bar' : 'line', stack: add ? 's' : undefined, id: String(r.id),
      itemStyle: { color: colors.get(r.id) ?? C.bar }, lineStyle: { color: colors.get(r.id) ?? C.bar }, barMaxWidth: 28,
      data: ks.map((k) => val(r.c.get(k)) / scale),
    }));
    if (add && rest.length) series.push({ name: `ほか${rest.length}`, type: 'bar', stack: 's', id: 'rest', itemStyle: { color: C.other }, lineStyle: { color: C.other }, barMaxWidth: 28, data: ks.map((k) => rest.reduce((s, r) => s + val(r.c.get(k)), 0) / scale) });
    const tot = ks.map((k) => val(t.totCol.get(k)) / scale);
    series.push({ name: '合計', type: 'line', stack: undefined, id: 'tot', itemStyle: { color: C.ink }, lineStyle: { color: C.ink }, barMaxWidth: 28, data: tot,
      ...({ symbolSize: 6, label: { show: true, position: 'top', color: C.ink, fontSize: 10, formatter: (p: { value: number }) => (p.value >= 100 ? Math.round(p.value).toLocaleString() : p.value.toFixed(1)) } } as object) } as never);
    return {
      grid: { left: 44, right: 10, top: 24, bottom: 46 },
      tooltip: { trigger: 'axis', confine: true },
      xAxis: { type: 'category', data: ks.map(lab), axisLabel: { color: C.axis, fontSize: 10, interval: 0, rotate: ks.length > 4 ? 35 : 0, formatter: (x: string) => x.replace(/〜.*$/, '〜') }, axisLine: { lineStyle: { color: C.line } } },
      yAxis: { type: 'value', name: scale === 1000 ? '千円' : unitLabel(v), nameTextStyle: { color: C.axis, fontSize: 10 }, axisLabel: { color: C.axis, fontSize: 10 }, splitLine: { lineStyle: { color: C.grid } } },
      series,
    };
  }, [t, rows, colors, v, ds]); // eslint-disable-line react-hooks/exhaustive-deps
  const span = blocks.length ? blocks[blocks.length - 1].dates.length : 0;
  return (
    <Shell titleId="trt" title={<h2 id="trt">推移</h2>} sub={`${blocks.length}まとまり・${span}日ずつ（同じ曜日の並び）・${metricLabel[v.metric]}・${LV[rowLevel(v)]}ごと`} onClose={onClose}>
      <div className="seg lsmode" role="radiogroup" aria-label="見せ方">
        <button role="radio" aria-checked={mode === 'g'} aria-pressed={mode === 'g'} onClick={() => setMode('g')}>グラフ</button>
        <button role="radio" aria-checked={mode === 't'} aria-pressed={mode === 't'} onClick={() => setMode('t')}>表</button>
      </div>
      <SqlNote q={q} what="推移の集計" />
      {mode === 'g' && opt && <>
        <EChart option={opt} height={300} onClick={(p) => { const k = t!.colKeys[p.dataIndex]; const b = blocks.find((x) => x.k === k); if (b) onBlock(b.dates); }} />
        <div className="trleg">{rows.slice(0, TOPN).map((r) => <span key={r.id}><i style={{ background: colors.get(r.id) }} />{ds.levels[t!.level][r.id][0]}</span>)}{add && rows.length > TOPN && <span><i style={{ background: C.other }} />ほか</span>}<span><i className="ln" />合計</span></div>
        <p className="sohelp">いちばん右が今の期間（②日付）。そこから同じ曜日の並びのまま、{Math.ceil(span / 7) * 7}日ずつさかのぼります。棒をタップすると、そのまとまりのグラフと内訳へ。{v0.metric === 'l' ? '最終販売は推移では出さないので、金額で見せています。' : ''}</p>
      </>}
      {mode === 't' && t && (
        <div className="mx trtb"><table>
          <thead><tr><th>{LV[t.level]}</th>{t.colKeys.map((k) => <th key={k}>{lab(k)}</th>)}</tr></thead>
          <tbody>
            <tr className="mt"><th>合計</th>{t.colKeys.map((k) => { const c = t.totCol.get(k); return <td key={k}>{c ? cellMain(c, v) : ''}</td>; })}</tr>
            {rows.map((r) => <tr key={r.id}><th>{ds.levels[t.level][r.id][0]}</th>{t.colKeys.map((k) => { const c = r.c.get(k); return <td key={k}>{c ? cellMain(c, v) : ''}</td>; })}</tr>)}
          </tbody>
        </table></div>
      )}
    </Shell>
  );
}
