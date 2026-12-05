import { hn } from '../../lib/period';
// パネルのグラフ（ECharts の設定を作る）
import { discRate, type Cell } from '../../lib/agg';

// 明暗で変わる色は CSS の変数から読む（グラフを作るときの画面の明暗に合わせる）
const cv = (n: string, d: string) => (typeof document === 'undefined' ? d : getComputedStyle(document.documentElement).getPropertyValue(n).trim() || d);
export const C = {
  cum: '#ff7a45', disc: '#f5a524', other: '#64748b', bar: '#338ced',
  get axis() { return cv('--mut', '#8b95ad'); }, get line() { return cv('--line', '#263049'); }, get grid() { return cv('--grid', '#1d2438'); },
  get halo() { return cv('--halo', '#0b0f19'); }, get cumtx() { return cv('--cumtx', '#ffb08f'); }, get ink() { return cv('--ink', '#e8ecf5'); },
};

export type Seg = { id: number | null; name: string; color: string; values: number[]; dim: boolean };

/** 棒（内訳の色で積み上げ）＋累積または値引率の線。 */
export function barLineOption(o: {
  labels: string[];
  tickLabel?: (i: number) => string;
  segs: Seg[];
  sel: Set<number>;
  ox?: (i: number) => boolean;
  drag?: [number, number] | null;
  line: 'cum' | 'disc';
  /** 累積の元（選んだ項目か全体） */
  lineVals: number[];
  /** 値引率の元 */
  rateCells: Cell[];
  fmt: (x: number) => string;
  height?: number;
  /** 左の目盛り（縦軸の値）。単位は unit に書く */
  axis?: { fmt: (x: number) => string; unit: string };
}) {
  const n = o.labels.length;
  const allSel = o.sel.size === 0 || o.sel.size >= n;
  const op = (i: number) => {
    let a = o.ox?.(i) ? 0.3 : 1;
    if (o.drag) a *= i >= o.drag[0] && i <= o.drag[1] ? 1 : 0.35;
    else if (!allSel && !o.sel.has(i)) a *= 0.45;
    return a;
  };
  const bars = o.segs.map((s, j) => ({
    id: 'b' + j, name: s.name, type: 'bar', stack: 'a', barCategoryGap: '18%', z: 2,
    emphasis: { disabled: true },
    data: s.values.map((v, i) => ({ value: v, itemStyle: { color: s.color, opacity: op(i) * (s.dim ? 0.25 : 1), borderRadius: j === o.segs.length - 1 ? [3, 3, 0, 0] : 0 } })),
    ...(j === 0 && o.drag ? { markArea: { silent: true, itemStyle: { color: 'rgba(255,255,255,.06)' }, data: [[{ xAxis: o.drag[0] }, { xAxis: o.drag[1] }]] } } : {}),
  }));
  const tot = o.lineVals.reduce((a, b) => a + b, 0) || 1;
  const lastSel = allSel ? -1 : Math.max(...[...o.sel].filter((k) => k >= 0 && k < n));
  const markAt = o.drag ? o.drag[1] : lastSel;
  let line: Record<string, unknown>, y2: Record<string, unknown>;
  if (o.line === 'cum') {
    let run = 0;
    const cum = o.lineVals.map((v) => +(((run += v) / tot) * 100).toFixed(1));
    line = {
      id: 'ln', name: '累積', type: 'line', yAxisIndex: 1, z: 5, symbolSize: 5, showSymbol: n <= 31, lineStyle: { color: C.cum, width: 2.5 }, itemStyle: { color: C.cum },
      data: cum.map((v, i) => (i === markAt && i < n - 1
        ? { value: v, symbolSize: 9, label: { show: true, position: i > n * 0.7 ? 'left' : 'right', formatter: `累積 ${v < 10 ? v.toFixed(1) : v.toFixed(0)}%`, color: C.cumtx, fontSize: 11, fontWeight: 700, textBorderColor: C.halo, textBorderWidth: 3 } }
        : v)),
      markLine: { silent: true, symbol: 'none', lineStyle: { color: C.axis, type: 'dashed', opacity: 0.6 }, label: { show: false }, data: [{ yAxis: 50 }, { yAxis: 80 }] },
    };
    y2 = { type: 'value', min: 0, max: 100, interval: 50, axisLabel: { color: C.cum, formatter: '{value}%', fontSize: 10 }, splitLine: { show: false } };
  } else {
    const r = o.rateCells.map((c) => { const x = discRate(c); return x == null ? null : +(x * 100).toFixed(2); });
    const ok = r.filter((x): x is number => x != null);
    const mx = Math.max(2, Math.ceil(Math.max(0, ...ok) / 2) * 2);
    const mk = ok.length ? r.indexOf(Math.max(...ok)) : -1;
    line = {
      id: 'ln', name: '値引率', type: 'line', yAxisIndex: 1, z: 5, symbolSize: 6, showSymbol: n <= 31, connectNulls: false, lineStyle: { color: C.disc, width: 2.5 }, itemStyle: { color: C.disc },
      data: r.map((v, i) => (i === mk && v != null ? { value: v, symbolSize: 9, label: { show: true, position: 'top', formatter: v.toFixed(1) + '%', color: C.disc, fontSize: 11, fontWeight: 700, textBorderColor: C.halo, textBorderWidth: 3 } } : v)),
    };
    y2 = { type: 'value', min: 0, max: mx, interval: mx / 2, axisLabel: { color: C.disc, formatter: '{value}%', fontSize: 10 }, splitLine: { show: false } };
  }
  return {
    animation: false,
    grid: { left: o.axis ? 44 : 6, right: 36, top: 22, bottom: 22 },
    tooltip: {
      trigger: 'axis', axisPointer: { type: 'shadow' }, confine: true,
      formatter: (ps: { dataIndex: number }[]) => {
        const i = ps[0]?.dataIndex ?? 0;
        const t = o.segs.reduce((a, s) => a + (s.values[i] || 0), 0);
        const lv = (line.data as (number | null | { value: number })[])[i];
        const x = lv == null ? null : typeof lv === 'object' ? lv.value : lv;
        return `${o.labels[i]}<br/><b>${o.fmt(t)}</b>${x == null ? '' : `<br/>${o.line === 'cum' ? '累積' : '値引率'} ${x}%`}`;
      },
    },
    xAxis: {
      type: 'category', data: o.labels,
      axisTick: { show: false }, axisLine: { lineStyle: { color: C.line } },
      axisLabel: { color: C.axis, fontSize: 10, interval: 0, formatter: (_: string, i: number) => (o.tickLabel ? o.tickLabel(i) : i % 2 ? '' : o.labels[i]) },
    },
    yAxis: [o.axis
      ? { type: 'value', name: o.axis.unit, nameTextStyle: { color: C.axis, fontSize: 10, align: 'left', padding: [0, 0, 0, -30] }, axisLabel: { color: C.axis, fontSize: 10, formatter: o.axis.fmt }, splitLine: { lineStyle: { color: C.grid } } }
      : { type: 'value', axisLabel: { show: false }, splitLine: { lineStyle: { color: C.grid } } }, y2],
    series: [...bars, line],
  };
}

/** 一つの項目の時間別（単色の棒＋累積／値引率） */
export function singleOption(cells: Cell[], labels: string[], mi: number, color: string, line: 'cum' | 'disc', ox: (i: number) => boolean, fmt: (x: number) => string) {
  const vals = cells.map((c) => c[mi]);
  const pk = vals.indexOf(Math.max(...vals));
  const opt = barLineOption({ labels, segs: [{ id: null, name: '', color, values: vals, dim: false }], sel: new Set(), ox, line, lineVals: vals, rateCells: cells, fmt });
  // ピークに印
  const s0 = opt.series[0] as { data: { value: number; label?: unknown }[] };
  if (pk >= 0 && vals[pk] > 0) s0.data[pk] = { ...s0.data[pk], label: { show: true, position: 'top', formatter: 'ピーク', color: C.ink, fontSize: 10, fontWeight: 700 } };
  if (line === 'cum') {
    // 半分・8割に届いた時刻
    let run = 0; const T = vals.reduce((a, b) => a + b, 0) || 1;
    const cum = vals.map((v) => (run += v) / T);
    const r5 = cum.findIndex((v) => v >= 0.5), r8 = cum.findIndex((v) => v >= 0.8);
    const ln = opt.series[opt.series.length - 1] as { data: unknown[] };
    [[r5, '半分'], [r8, '8割']].forEach(([k, lb]) => {
      const i = k as number;
      if (i < 0) return;
      ln.data[i] = { value: +(cum[i] * 100).toFixed(1), symbolSize: 9, label: { show: true, position: 'right', formatter: `${lb} ${hn(+labels[i])}`, color: C.cumtx, fontSize: 10, textBorderColor: C.halo, textBorderWidth: 3 } };
    });
  }
  return opt;
}

/** 内訳ごとの累積カーブ（何時までに何%売れたか） */
export function cumCurvesOption(ids: number[], ser: (id: number) => number[], color: (id: number) => string, name: (id: number) => string, hl: number | null, labels: string[], ox: (i: number) => boolean) {
  const order = hl != null && ids.includes(hl) ? [...ids.filter((i) => i !== hl), hl] : ids;
  const oxAreas: [{ xAxis: number }, { xAxis: number }][] = [];
  labels.forEach((_, i) => { if (ox(i)) oxAreas.push([{ xAxis: i }, { xAxis: i }]); });
  return {
    animation: false,
    grid: { left: 34, right: 10, top: 10, bottom: 22 },
    tooltip: { trigger: 'axis', confine: true, valueFormatter: (x: number) => x + '%' },
    xAxis: { type: 'category', boundaryGap: false, data: labels, axisTick: { show: false }, axisLine: { lineStyle: { color: C.line } }, axisLabel: { color: C.axis, fontSize: 10, interval: 1 } },
    yAxis: { type: 'value', min: 0, max: 100, interval: 50, axisLabel: { color: C.axis, fontSize: 10, formatter: '{value}%' }, splitLine: { lineStyle: { color: C.grid } } },
    series: order.map((id, j) => {
      const a = ser(id), T = a.reduce((p, q) => p + q, 0) || 1;
      let s = 0;
      return {
        id: String(id), name: name(id), type: 'line', triggerLineEvent: true, showSymbol: false, z: hl === id ? 4 : 2,
        lineStyle: { color: color(id), width: hl === id ? 3.5 : 2, opacity: hl != null && hl !== id ? 0.25 : 1 }, itemStyle: { color: color(id) },
        emphasis: { disabled: true },
        data: a.map((v) => +(((s += v) / T) * 100).toFixed(1)),
        ...(j === 0 ? {
          markLine: { silent: true, symbol: 'none', lineStyle: { color: C.axis, type: 'dashed', opacity: 0.6 }, label: { show: false }, data: [{ yAxis: 50 }, { yAxis: 80 }] },
          markArea: { silent: true, itemStyle: { color: 'rgba(139,149,173,.08)' }, data: oxAreas },
        } : {}),
      };
    }),
  };
}
