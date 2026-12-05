// 次にできること：今の表から自然に進める先（表の下に出す）
import { useApp, LV } from '../state/store';
import type { TableData } from '../lib/agg';
import { chainOf } from './SalesTable';
import { changeView } from './toast';

const IC: Record<string, string> = {
  in: 'M9 6l6 6-6 6', up: 'M15 6l-6 6 6 6', rank: 'M4 6h16M4 12h10M4 18h6',
  col: 'M4 4h16v16H4zM10 4v16M15 4v16', clock: 'M12 4a8 8 0 1 0 0 16a8 8 0 1 0 0-16M12 8v4l3 2', chart: 'M5 19V11M10 19V5M15 19v-6M20 19V9',
  warn: 'M12 4l9 16H3zM12 10v4M12 17v.5',
};

export function NextSteps({ data, onCell, onStockout, onWeekday }: { data: TableData; onCell: (rowId: number | null, colKey: number | null) => void; onStockout: () => void; onWeekday: () => void }) {
  const ds = useApp((s) => s.ds)!;
  const v = useApp((s) => s.v);
  const set = useApp((s) => s.set);
  const d = v.path.length, lvl = data.level;
  const cur = d ? ds.levels[d - 1][v.path[d - 1]][0] : '全部門';
  const out: { ic: string; t: string; s: string; f: () => void }[] = [];
  const top = data.rows.filter((r) => !r.ex).reduce<TableData['rows'][number] | null>((m, r) => (!m || r.t[1] > m.t[1] ? r : m), null);
  if (top && lvl < 3) { const nm = ds.levels[lvl][top.id][0]; out.push({ ic: 'in', t: `${nm}の中を見る`, s: `いちばん売れている${LV[lvl]}を${LV[lvl + 1]}別に`, f: () => set({ path: chainOf(ds, lvl, top.id), flat: null }) }); }
  if (top && lvl === 3) { const nm = ds.levels[3][top.id][0]; out.push({ ic: 'chart', t: `${nm}の売れ方を見る`, s: '1位の商品の時間別・日別のグラフ', f: () => onCell(top.id, null) }); }
  if (lvl < 3 && v.flat == null && d < 3) out.push({ ic: 'rank', t: `${cur}の商品ランキング`, s: '階層を飛ばして商品を売上順に', f: () => set({ flat: 3, sk: 'tot', sd: 'd', sx: false }) });
  if (v.axis === 'date') {
    let best: number | null = null, bv = -1;
    data.colKeys.forEach((k) => { const c = data.totCol.get(k); const x = c ? c[1] : 0; if (x > bv) { bv = x; best = k; } });
    if (best != null && data.colKeys.length > 1) { const b = best; out.push({ ic: 'clock', t: `${ds.dates[b].label}の時間帯を見る`, s: '期間でいちばん売れた日を時間帯別に', f: () => set({ period: `d:${b}`, axis: 'hour' }) }); }
  } else out.push({ ic: 'col', t: '日別に切り替える', s: v.axis === 'hour' ? '日付を横に並べて日ごとの動きを見る' : '店舗比較から日付の表へ', f: () => set({ axis: 'date' }) });
  out.splice(Math.min(2, out.length), 0, { ic: 'warn', t: '売り切れの疑いを見る', s: '店全体の最終販売より早く売れなくなった売れ筋と、その日別推移', f: onStockout });
  out.splice(Math.min(3, out.length), 0, { ic: 'clock', t: '曜日×時間帯で見る', s: '曜日ごとの1日平均。人を厚くする時間帯の目安に', f: onWeekday });
  if (v.flat != null) out.push({ ic: 'up', t: 'ふつうの階層表示に戻す', s: `${LV[Math.min(d, 3)]}別の表に戻る`, f: () => set({ flat: null }) });
  else if (d) out.push({ ic: 'up', t: `${d > 1 ? ds.levels[d - 2][v.path[d - 2]][0] : '全部門'}に戻る`, s: '1つ上の階層へ', f: () => set({ path: v.path.slice(0, -1) }) });
  return (
    <section className="nx" aria-label="次にできること">
      <h4>次にできること</h4>
      {out.slice(0, 6).map((x, i) => (
        <button key={i} onClick={() => { if (x.f === onStockout || x.f === onWeekday) x.f(); else changeView(x.t, x.f); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d={IC[x.ic]} /></svg>
          <span><b>{x.t}</b><small>{x.s}</small></span><i>›</i>
        </button>
      ))}
    </section>
  );
}
