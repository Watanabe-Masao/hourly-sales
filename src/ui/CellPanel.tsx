// グラフと内訳：表の数字をタップすると開く。時間別の棒＋累積（または値引率）
import { useEffect, useMemo, useState } from 'react';
import { query } from '../data/duck';
import { useApp, LCOL, rowLevel } from '../state/store';
import { periodDates, hourLabel } from '../lib/period';
import { discRate, zero, addTo, type Cell } from '../lib/agg';
import { money, fmtInt, rateTxt } from '../lib/fmt';
import { EChart } from './EChart';

export type Scope = { rowId: number | null; colKey: number | null };

export function CellPanel({ scope, onClose }: { scope: Scope; onClose: () => void }) {
  const ds = useApp((s) => s.ds)!;
  const v = useApp((s) => s.v);
  const [line, setLine] = useState<'cum' | 'disc'>('cum');
  const [byH, setByH] = useState<Cell[] | null>(null);
  const lvl = rowLevel(v);
  const dates = scope.colKey != null && v.axis === 'date' ? [scope.colKey] : periodDates(ds, v.period, v.from, v.to);
  const store = scope.colKey != null && v.axis === 'store' ? scope.colKey : v.store;
  const hourSel = scope.colKey != null && v.axis === 'hour' ? [scope.colKey, scope.colKey] : [v.h1, v.h2];

  useEffect(() => {
    const w = [`d IN (${dates.join(',') || -1})`];
    if (store >= 0) w.push(`store = ${store}`);
    if (scope.rowId != null) w.push(`${LCOL[lvl]} = ${scope.rowId}`);
    else if (v.path.length) w.push(`${LCOL[v.path.length - 1]} = ${v.path[v.path.length - 1]}`);
    for (const e of v.ex) { const [l, id] = e.split(':').map(Number); w.push(`${LCOL[l]} <> ${id}`); }
    query(`SELECT h, sum(q)::DOUBLE q, sum(a)::DOUBLE a, sum(disc)::DOUBLE disc, sum(disc_ex)::DOUBLE dx FROM facts WHERE ${w.join(' AND ')} GROUP BY 1`).then((res) => {
      const m = new Map(res.map((r) => [Number(r.h), [Number(r.q), Number(r.a), Number(r.disc), Number(r.dx)] as Cell]));
      setByH(ds.hours.map((h) => m.get(h) || zero()));
    });
  }, [ds, v, scope.rowId, scope.colKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const name = scope.rowId != null ? ds.levels[lvl][scope.rowId][0] : (v.path.length ? ds.levels[v.path.length - 1][v.path[v.path.length - 1]][0] : '全部門') + ' 計';
  const inH = (h: number) => hourSel[0] == null || hourSel[1] == null || (h >= hourSel[0]! && h <= hourSel[1]!);
  const cell = useMemo(() => (byH ? byH.reduce((a, c, i) => (inH(ds.hours[i]) ? addTo(a, c) : a), zero()) : zero()), [byH]); // eslint-disable-line react-hooks/exhaustive-deps

  const option = useMemo(() => {
    if (!byH) return {};
    const amt = byH.map((c) => c[1]);
    const T = amt.reduce((a, b) => a + b, 0) || 1;
    let run = 0;
    const cum = amt.map((x) => +((run += x) / T * 100).toFixed(1));
    const rate = byH.map((c) => { const r = discRate(c); return r == null ? null : +(r * 100).toFixed(1); });
    const isDisc = line === 'disc';
    return {
      grid: { left: 8, right: 40, top: 24, bottom: 24, containLabel: true },
      tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
      xAxis: { type: 'category', data: ds.hours.map((h) => String(h)), axisLabel: { color: '#8b95ad', interval: 1 }, axisLine: { lineStyle: { color: '#263049' } } },
      yAxis: [
        { type: 'value', axisLabel: { show: false }, splitLine: { lineStyle: { color: '#1d2438' } } },
        { type: 'value', max: isDisc ? undefined : 100, axisLabel: { color: isDisc ? '#f5a524' : '#ff7a45', formatter: '{value}%' }, splitLine: { show: false } },
      ],
      series: [
        { name: '金額', type: 'bar', data: amt.map((x, i) => ({ value: x, itemStyle: { color: inH(ds.hours[i]) ? '#338ced' : 'rgba(51,140,237,.3)', borderRadius: [3, 3, 0, 0] } })),
          tooltip: { valueFormatter: (x: number) => money(x, v.unit) } },
        isDisc
          ? { name: '値引率', type: 'line', yAxisIndex: 1, data: rate, symbolSize: 6, lineStyle: { color: '#f5a524', width: 2.5 }, itemStyle: { color: '#f5a524' }, tooltip: { valueFormatter: (x: number) => (x == null ? '—' : x + '%') } }
          : { name: '累積', type: 'line', yAxisIndex: 1, data: cum, symbolSize: 5, lineStyle: { color: '#ff7a45', width: 2.5 }, itemStyle: { color: '#ff7a45' },
              markLine: { silent: true, symbol: 'none', lineStyle: { color: '#8b95ad', type: 'dashed' }, label: { show: false }, data: [{ yAxis: 50 }, { yAxis: 80 }] },
              tooltip: { valueFormatter: (x: number) => x + '%' } },
      ],
    };
  }, [byH, line, v.unit]); // eslint-disable-line react-hooks/exhaustive-deps

  const dTxt = dates.length === 1 ? ds.dates[dates[0]].label : `${ds.dates[dates[0]]?.label}〜${ds.dates[dates[dates.length - 1]]?.label}`;
  return (
    <div className="sh on">
      <div className="bd" onClick={onClose} />
      <div className="pn cpn" role="dialog" aria-label={name}>
        <div className="shh"><div className="tt"><b>{name}</b><small>{store < 0 ? '全店' : ds.stores[store] + '店'}・{dTxt}・{hourLabel(hourSel[0], hourSel[1])}</small></div><button className="ib" onClick={onClose} aria-label="閉じる">×</button></div>
        <div className="shb">
          <div className="kp">
            <div><span>金額</span><b>{money(cell[1], v.unit)}</b></div>
            <div><span>数量</span><b>{fmtInt(cell[0])}点</b></div>
            <div><span>単価</span><b>{cell[0] ? fmtInt(cell[1] / cell[0]) + '円' : '—'}</b></div>
            <div><span>値引</span><b>{money(-cell[2], v.unit)}<small> {rateTxt(cell)}</small></b></div>
          </div>
          <h4 className="chh">時間別
            <span className="lnt">
              <button aria-pressed={line === 'cum'} onClick={() => setLine('cum')}>累積</button>
              <button aria-pressed={line === 'disc'} className="d" onClick={() => setLine('disc')}>値引率</button>
            </span>
          </h4>
          {byH ? <EChart option={option} height={220} /> : <p className="mut">集計中…</p>}
          <p className="mut">{line === 'cum' ? 'オレンジの線は累積（左から足して右端で100%）。点線は50%と80%。' : '黄色の線は値引率（右の目盛り）。'}</p>
        </div>
      </div>
    </div>
  );
}
