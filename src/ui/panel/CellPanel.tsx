// グラフと内訳パネル：表のマスをタップすると開く。
// 内訳（ツリーマップ）・時間別・時間の売れ方・日別を、同じ範囲・同じ色で連動させる。
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { query } from '../../data/duck';
import { useApp, LV } from '../../state/store';
import { hourLabel } from '../../lib/period';
import { discRate, type Cell } from '../../lib/agg';
import { money, fmtInt } from '../../lib/fmt';
import {
  ancestors, nodeName, panelSql, parentOf, sameArr, sameNode, shapePanel, siblings, siblingSql, sumAt,
  type Node, type PanelData, type Row, type Scope,
} from '../../lib/scope';
import { EChart } from '../EChart';
import { chainOf, CMPC, OTHER } from '../SalesTable';
import { toast } from '../toast';
import { barLineOption, type Seg } from './charts';
import { Treemap, type TmItem } from './Treemap';
import { KidsTime } from './KidsTime';

type Drag = { k: 'h' | 'd'; lo: number; hi: number } | null;

export function CellPanel({ init, pdates, tableHours, tableColors, tableLevel, onClose }: {
  init: Scope; pdates: number[]; tableHours: number[]; tableColors: Map<number, string>; tableLevel: number; onClose: () => void;
}) {
  const ds = useApp((s) => s.ds)!;
  const v = useApp((s) => s.v);
  const set = useApp((s) => s.set);
  const [sc, setSc] = useState<Scope>(init);
  const [orig, setOrig] = useState<Scope>(init);
  const [stack, setStack] = useState<Node[]>([]);
  const [hl, setHlRaw] = useState<number | null>(null);
  const [dp, setDp] = useState<Node[] | null>(null);
  const [line, setLine] = useState<'cum' | 'disc'>('cum');
  const [drag, setDrag] = useState<Drag>(null);
  const [data, setData] = useState<PanelData | null>(null);
  const [sib, setSib] = useState<{ id: number; v: number }[] | null>(null);
  const mi = v.metric === 'q' ? 0 : 1;
  const fmt = (x: number) => (mi ? money(x, v.unit) : fmtInt(x) + '点');
  const fmtCell = (c: Cell) => money(c[1], v.unit);

  useEffect(() => {
    let alive = true;
    const q = panelSql(ds, sc, pdates, v.ex);
    Promise.all([query(q.kidsH), query(q.kidsD), query(q.tot)]).then(([a, b, t]) => {
      if (alive) setData(shapePanel(ds, sc, a as unknown as Row[], b as unknown as Row[], (t[0] || {}) as Record<string, number>));
    });
    return () => { alive = false; };
  }, [ds, sc, pdates, v.ex]);

  // Escape で閉じる
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { if (sib) setSib(null); else onClose(); } };
    document.addEventListener('keydown', k);
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', k); document.body.style.overflow = ''; };
  }, [onClose, sib]);

  const hIdx = useMemo(() => { const s = new Set(sc.hours); return ds.hours.map((h, i) => (s.has(h) ? i : -1)).filter((i) => i >= 0); }, [ds, sc.hours]);
  const hSel = useMemo(() => new Set(hIdx), [hIdx]);
  const tH = useMemo(() => new Set(tableHours), [tableHours]);
  const ox = (i: number) => !tH.has(ds.hours[i]);
  const dIdx = pdates;
  const dSelN = useMemo(() => { const s = new Set(sc.dates); return new Set(dIdx.map((k, n) => (s.has(k) ? n : -1)).filter((n) => n >= 0)); }, [dIdx, sc.dates]);

  const kidsOK = !!data && sc.node[0] < 3 && data.kidsH.size > 1;

  // 内訳の色：今の範囲で大きい順に上位7つへ色。表と同じ階層なら表の色をそのまま使う（色は項目について回る）
  const col = useMemo(() => {
    const m = new Map<number, string>();
    if (!data || !kidsOK) return m;
    const rk = [...data.kidsH.entries()].map(([id, H]) => [id, sumAt(H, hIdx)[mi]] as const).sort((a, b) => b[1] - a[1]);
    const used = new Set<string>();
    if (data.CL === tableLevel) rk.forEach(([id]) => { const c = tableColors.get(id); if (c) { m.set(id, c); used.add(c); } });
    const free = CMPC.filter((c) => !used.has(c));
    let n = m.size;
    rk.forEach(([id]) => { if (m.has(id)) return; m.set(id, n < 7 && free.length ? free.shift()! : OTHER); n++; });
    return m;
  }, [data, kidsOK, hIdx, mi, tableColors, tableLevel]);
  const ids = useMemo(() => [...col.keys()].filter((id) => col.get(id) !== OTHER).slice(0, 7), [col]);
  const colorOf = (id: number) => col.get(id) || OTHER;

  const hlOk = hl != null && !!data?.kidsH.has(hl) ? hl : null;
  const setHl = (id: number | null) => { setHlRaw(id); setDp(id != null && data ? [[data.CL, id]] : null); };

  if (!data) {
    return <Shell title={<b>{nodeName(ds, sc.node)}</b>} sub="" onClose={onClose}><p className="mut">集計中…</p></Shell>;
  }

  const hk = hlOk != null ? { H: data.kidsH.get(hlOk)!, D: data.kidsD.get(hlOk) } : null;
  const serH = hk ? hk.H : data.byH;
  const serD = hk && hk.D ? hk.D : hk ? ds.dates.map((): Cell => [0, 0, 0, 0]) : data.byD;
  const c = hk ? sumAt(hk.H, hIdx) : data.cell;
  const name = nodeName(ds, sc.node);
  const hlName = hlOk != null ? ds.levels[data.CL][hlOk][0] : '';

  // ---- 移動
  const goTo = (n: Node, msg?: string) => {
    setStack((s) => [...s, sc.node]); setSc({ ...sc, node: n }); setOrig({ ...orig, node: n }); setHlRaw(null); setDp(null); setSib(null);
    if (msg) toast(`${msg}へ（‹で戻る）`);
  };
  const back = () => {
    if (dp && dp.length > 1) { setDp(dp.slice(0, -1)); return; }
    if (!stack.length) return;
    const n = stack[stack.length - 1];
    setStack(stack.slice(0, -1)); setSc({ ...sc, node: n }); setOrig({ ...orig, node: n }); setHlRaw(null); setDp(null);
  };
  const openSib = async () => {
    if (sib) { setSib(null); return; }
    if (sc.node[0] < 0) return;
    const r = (await query(siblingSql(ds, sc.node, sc, mi))) as unknown as { k: number; v: number }[];
    const m = new Map(r.map((x) => [Number(x.k), Number(x.v)]));
    setSib(siblings(ds, sc.node).map((id) => ({ id, v: m.get(id) || 0 })).sort((a, b) => b.v - a.v));
  };

  // ---- 範囲（棒をタップ・なぞる）
  const has = (x: Cell | undefined) => !!x && (x[0] !== 0 || x[1] !== 0);
  const pickH = (lo: number, hi: number, final: boolean) => {
    if (!final) { setDrag({ k: 'h', lo, hi }); return; }
    setDrag(null);
    if (lo < 0) return;
    while (lo <= hi && !has(data.byH[lo])) lo++;
    while (hi >= lo && !has(data.byH[hi])) hi--;
    if (lo > hi) { toast('売上のない範囲です'); return; }
    setSc({ ...sc, hours: ds.hours.slice(lo, hi + 1) });
  };
  const pickD = (lo: number, hi: number, final: boolean) => {
    if (!final) { setDrag({ k: 'd', lo, hi }); return; }
    setDrag(null);
    if (lo < 0) return;
    while (lo <= hi && !has(data.byD[dIdx[lo]])) lo++;
    while (hi >= lo && !has(data.byD[dIdx[hi]])) hi--;
    if (lo > hi) { toast('売上のない範囲です'); return; }
    setSc({ ...sc, dates: dIdx.slice(lo, hi + 1) });
  };

  // ---- 積み上げの段
  const segsOf = (get: (id: number) => number[], total: number[]): Seg[] => {
    if (!kidsOK) return [{ id: null, name: '', color: '#338ced', values: total, dim: false }];
    let order = ids.slice();
    if (hlOk != null && order.includes(hlOk)) order = [hlOk, ...order.filter((x) => x !== hlOk)];
    const segs: Seg[] = order.map((id) => ({ id, name: ds.levels[data.CL][id][0], color: colorOf(id), values: get(id), dim: hlOk != null && hlOk !== id }));
    const rest = total.map((t, i) => Math.max(0, t - segs.reduce((a, s) => a + s.values[i], 0)));
    if (rest.some((x) => x > 0)) segs.push({ id: null, name: 'その他', color: OTHER, values: rest, dim: hlOk != null && ids.includes(hlOk) });
    return segs;
  };
  const hLabels = ds.hours.map(String);
  const optH = barLineOption({
    labels: hLabels, segs: segsOf((id) => data.kidsH.get(id)!.map((x) => x[mi]), data.byH.map((x) => x[mi])),
    sel: hSel, ox, drag: drag?.k === 'h' ? [drag.lo, drag.hi] : null, line, lineVals: serH.map((x) => x[mi]), rateCells: serH, fmt,
  });
  const dLab = (n: number) => ds.dates[dIdx[n]].label.replace(/\(.\)/, '');
  const one = dSelN.size === 1 ? [...dSelN][0] : -1;
  const step = dIdx.length > 20 ? 7 : dIdx.length > 10 ? 2 : 1;
  const dTick = (n: number) => (n === one ? dLab(n) : one >= 0 && Math.abs(n - one) <= (step > 2 ? 2 : 1) ? '' : n % step === 0 ? dLab(n) : '');
  const optD = dIdx.length > 1 ? barLineOption({
    labels: dIdx.map((_, n) => dLab(n)), tickLabel: dTick,
    segs: segsOf((id) => dIdx.map((k) => (data.kidsD.get(id)?.[k][mi]) || 0), dIdx.map((k) => data.byD[k][mi])),
    sel: dSelN, drag: drag?.k === 'd' ? [drag.lo, drag.hi] : null, line, lineVals: dIdx.map((k) => serD[k][mi]), rateCells: dIdx.map((k) => serD[k]), fmt,
  }) : null;

  // ---- 読み出し（なぞっている間はその範囲）
  const cumTo = (vals: number[], end: number) => { const T = vals.reduce((a, b) => a + b, 0); let a = 0; vals.forEach((x, i) => { if (i <= end) a += x; }); return T ? ` ・累積${((a / T) * 100).toFixed(a / T < 0.1 ? 1 : 0)}%` : ''; };
  const range = (lo: number, hi: number) => Array.from({ length: hi - lo + 1 }, (_, i) => lo + i);
  const rdH = drag?.k === 'h'
    ? { c: sumAt(serH, range(drag.lo, drag.hi)), t: (drag.lo === drag.hi ? `${ds.hours[drag.lo]}時台` : `${ds.hours[drag.lo]}〜${ds.hours[drag.hi] + 1}時`) + cumTo(serH.map((x) => x[mi]), drag.hi) }
    : { c: sumAt(serH, hIdx), t: hLabel(sc.hours, ds.hours) + (hk ? '・' + hlName : '') };
  const rdD = drag?.k === 'd'
    ? { c: sumAt(serD, range(drag.lo, drag.hi).map((n) => dIdx[n])), t: (drag.lo === drag.hi ? ds.dates[dIdx[drag.lo]].label : `${dLab(drag.lo)}〜${dLab(drag.hi)}`) + cumTo(dIdx.map((k) => serD[k][mi]), drag.hi) }
    : { c: sumAt(serD, sc.dates), t: dText(ds, sc.dates) + (hk ? '・' + hlName : '') };

  // ---- ツリーマップ（なぞっている範囲があればその範囲）
  const tmItems: TmItem[] = (() => {
    if (!kidsOK) return [];
    let pick: (id: number) => number;
    if (drag?.k === 'h') pick = (id) => sumAt(data.kidsH.get(id)!, range(drag.lo, drag.hi))[mi];
    else if (drag?.k === 'd') pick = (id) => { const D = data.kidsD.get(id); return D ? sumAt(D, range(drag.lo, drag.hi).map((n) => dIdx[n]))[mi] : 0; };
    else pick = (id) => sumAt(data.kidsH.get(id)!, hIdx)[mi];
    let items = [...data.kidsH.keys()].map((id) => ({ id: id as number | null, name: ds.levels[data.CL][id][0], v: Math.max(0, pick(id)), color: colorOf(id) })).filter((x) => x.v > 0).sort((a, b) => b.v - a.v);
    if (items.length > 12) { const r = items.slice(12).reduce((a, b) => a + b.v, 0); items = [...items.slice(0, 12), { id: null, name: `他 ${items.length - 12}件`, v: r, color: OTHER }]; }
    return items;
  })();
  const tmLabel = drag?.k === 'h' ? rdH.t.split(' ・')[0] : drag?.k === 'd' ? rdD.t.split(' ・')[0] : '上の範囲';

  // ---- KPI
  const sh = (a: Cell, b: Cell) => (b[1] ? ((a[1] / b[1]) * 100).toFixed(a[1] / b[1] < 0.01 ? 2 : 1) + '%' : '—');
  const r = discRate(c);
  const kp: [string, ReactNode][] = [
    ['金額', money(c[1], v.unit)], ['数量', <>{fmtInt(c[0])}<small>点</small></>], ['単価', c[0] ? <>{fmtInt(c[1] / c[0])}<small>円</small></> : '—'],
    ['値引', <>{money(c[2] ? -c[2] : 0, v.unit)}<small>{r != null ? ` ${(r * 100).toFixed(1)}%` : ''}</small></>],
  ];
  if (hk) kp.push([`${name}内の比率`, sh(c, data.cell)]);
  else if (sc.node[0] > 0) kp.push([`${nodeName(ds, parentOf(ds, sc.node))}内の比率`, sh(c, data.parT)]);
  if (hk || sc.node[0] >= 0) kp.push(['全体比', sh(c, data.allT)]);
  const span = kp.length % 3 ? 3 - (kp.length % 3) + 1 : 1;

  // ---- 表と範囲がずれたとき：表に反映／表で開く
  const moved = !sameArr(sc.hours, orig.hours) || !sameArr(sc.dates, orig.dates);
  const diff = moved && (!sameArr(sc.hours, tableHours) || !sameArr(sc.dates, pdates));
  const keyMoved = !sameNode(sc.node, init.node);
  const apply = () => {
    const n = sc.node;
    const path = n[0] < 0 ? [] : n[0] < 3 ? chainOf(ds, n[0], n[1]) : chainOf(ds, 2, ds.levels[3][n[1]][1]);
    const all = sameArr(sc.hours, ds.hours);
    const d = sc.dates;
    const per = sameArr(d, pdates) ? {} : d.length === 1 ? { period: `d:${d[0]}` } : { period: 'custom', from: d[0], to: d[d.length - 1] };
    set({ path, flat: null, h1: all ? null : sc.hours[0], h2: all ? null : sc.hours[sc.hours.length - 1], ...per, ...(sc.store !== v.store ? { store: sc.store } : {}) });
    onClose(); toast('表で開きました');
  };

  const title = (
    <>
      <span className="cst">
        {ancestors(ds, sc.node).map((a) => (
          <span key={a.join(':')}><button className="up" onClick={() => goTo(a, nodeName(ds, a))}>{nodeName(ds, a)}</button><i className="sep">›</i></span>
        ))}
        <button className="cur" onClick={openSib} disabled={sc.node[0] < 0} aria-haspopup="listbox" aria-expanded={!!sib}>{name}{sc.node[0] >= 0 && <i aria-hidden="true"> ▾</i>}</button>
      </span>
    </>
  );
  const sub = (
    <>
      {sc.store < 0 ? '全店' : ds.stores[sc.store] + '店'}・{dText(ds, sc.dates)}・{hLabel(sc.hours, ds.hours)}
      {moved && <button className="rs" onClick={() => setSc({ ...orig, node: sc.node })}>元のマスに戻す</button>}
    </>
  );

  return (
    <Shell title={title} sub={sub} onClose={onClose} onBack={stack.length || (dp && dp.length > 1) ? back : undefined}
      foot={diff || keyMoved ? (
        <div className="csf"><span><b>{diff ? '表と範囲が違います' : name}</b>{diff ? `${dText(ds, sc.dates)}・${hLabel(sc.hours, ds.hours)}` : 'を表で見る'}</span>
          <button className="ok" onClick={apply}>{keyMoved ? '表で開く' : '表に反映'}</button></div>
      ) : null}>
      {sib && (
        <div className="sibp" role="listbox">
          <p>同じ{LV[sc.node[0]]}に切り替え（今の範囲の{mi ? '金額' : '数量'}）</p>
          {(() => { const T = sib.reduce((a, b) => a + b.v, 0); return sib.map((s) => (
            <button key={s.id} role="option" aria-selected={s.id === sc.node[1]} disabled={!s.v || s.id === sc.node[1]} onClick={() => goTo([sc.node[0], s.id])}>
              <span>{ds.levels[sc.node[0]][s.id][0]}</span><b>{fmt(s.v)}</b><em>{T ? ((s.v / T) * 100).toFixed(s.v / T < 0.1 ? 1 : 0) + '%' : ''}</em>
            </button>)); })()}
        </div>
      )}
      <div className="kp">{kp.map(([l, x], i) => <div key={l} style={i === kp.length - 1 && span > 1 ? { gridColumn: `span ${span}` } : undefined}><span>{l}</span><b>{x}</b></div>)}</div>

      {kidsOK && (
        <section className="ch">
          <h4>内訳（{LV[data.CL]}）<small>{tmLabel}・{mi ? '金額' : '数量'}</small></h4>
          {hk && (
            <div className="hlb"><i style={{ background: colorOf(hlOk!) }} /><b>{hlName}</b>を選択中
              {<button onClick={() => goTo([data.CL, hlOk!], hlName)}>中へ ›</button>}
              <button onClick={() => setHl(null)}>解除</button></div>
          )}
          <Treemap items={tmItems} hl={hlOk} onTap={(id) => setHl(hlOk === id ? null : id)} fmt={fmt} />
        </section>
      )}

      <section className="ch">
        <h4>時間別
          <span className="lnt">
            <button aria-pressed={line === 'cum'} onClick={() => setLine('cum')}>累積</button>
            <button aria-pressed={line === 'disc'} className="d" onClick={() => setLine('disc')}>値引率</button>
          </span>
          <small>{dText(ds, sc.dates)}</small>
        </h4>
        <div className="rd">{fmtCell(rdH.c)}<small>{fmtInt(rdH.c[0])}点{rdH.c[0] ? '・単価' + fmtInt(rdH.c[1] / rdH.c[0]) + '円' : ''}</small><small>{rdH.t}</small></div>
        <EChart option={optH} height={210} pick={pickH} />
        <ShareTable keys={ds.hours.map((_, i) => i)} label={(i) => ds.hours[i] + '時'} src={serH} sel={hSel} ox={ox} mi={mi} unit={v.unit}
          onPick={(i) => setSc({ ...sc, hours: [ds.hours[i]] })} />
      </section>

      {kidsOK && (
        <KidsTime ds={ds} data={data} ids={ids} color={colorOf} hl={hlOk} setHl={setHl} mi={mi} ox={ox} line={line} setLine={setLine}
          sc={sc} ex={v.ex} fmt={fmt} dp={dp} setDp={setDp} />
      )}

      {optD && (
        <section className="ch">
          <h4>日別<small>{hLabel(sc.hours, ds.hours)}</small></h4>
          <div className="rd">{fmtCell(rdD.c)}<small>{fmtInt(rdD.c[0])}点{rdD.c[0] ? '・単価' + fmtInt(rdD.c[1] / rdD.c[0]) + '円' : ''}</small><small>{rdD.t}</small></div>
          <EChart option={optD} height={190} pick={pickD} />
          <ShareTable keys={dIdx} label={(k) => ds.dates[k].label} src={serD} sel={new Set(sc.dates)} mi={mi} unit={v.unit}
            onPick={(k) => setSc({ ...sc, dates: [k] })} />
        </section>
      )}
      <p className="hint">{line === 'disc' ? '黄色の線は値引率（右の目盛り）。' : 'オレンジの線は累積構成比（左から足して右端で100%）。'}内訳の四角をタップ → その項目を強調。棒をタップ・横になぞる → パネル全体がその範囲に。薄い棒は表の絞り込みの外</p>
    </Shell>
  );
}

function dText(ds: { dates: { label: string }[] }, d: number[]) {
  if (!d.length) return '—';
  return d.length === 1 ? ds.dates[d[0]].label : `${ds.dates[d[0]].label}〜${ds.dates[d[d.length - 1]].label}`;
}
function hLabel(hs: number[], all: number[]) {
  if (sameArr(hs, all)) return '終日';
  return hourLabel(hs[0], hs[hs.length - 1]);
}

function Shell({ title, sub, onClose, onBack, foot, children }: {
  title: ReactNode; sub: ReactNode; onClose: () => void; onBack?: () => void; foot?: ReactNode; children: ReactNode;
}) {
  return (
    <div className="sh on">
      <div className="bd" onClick={onClose} />
      <div className="pn cpn" role="dialog" aria-modal="true">
        <div className="shh">
          {onBack && <button className="ib" aria-label="ひとつ戻る" onClick={onBack}>‹</button>}
          <div className="tt">{title}<small>{sub}</small></div>
          <button className="ib" onClick={onClose} aria-label="閉じる">×</button>
        </div>
        <div className="shb">{children}</div>
        {foot}
      </div>
    </div>
  );
}

/** グラフの下の表：金額・点数・構成比・累積構成比 */
function ShareTable({ keys, label, src, sel, ox, mi, unit, onPick }: {
  keys: number[]; label: (k: number) => string; src: Cell[]; sel: Set<number>; ox?: (k: number) => boolean; mi: number; unit: 'k' | 'y'; onPick: (k: number) => void;
}) {
  const T = keys.reduce((a, k) => a + (src[k]?.[mi] || 0), 0);
  if (!T) return null;
  let run = 0;
  return (
    <details className="ctd">
      <summary>表で見る（構成比・累積構成比）</summary>
      <table className="ctb">
        <thead><tr><th /><th>金額</th><th>点数</th><th>構成比</th><th>累積</th></tr></thead>
        <tbody>
          {keys.map((k) => {
            const x = src[k]; run += x[mi];
            const z = !x[0] && !x[1];
            return (
              <tr key={k} className={(sel.has(k) ? 'on' : '') + (ox?.(k) ? ' ox' : '') + (z ? ' zr' : '')} onClick={() => !z && onPick(k)}>
                <th>{label(k)}</th><td>{money(x[1], unit)}</td><td>{fmtInt(x[0])}</td><td>{((x[mi] / T) * 100).toFixed(1)}%</td>
                <td className="cu"><span style={{ width: `${((run / T) * 100).toFixed(1)}%` }} />{((run / T) * 100).toFixed(1)}%</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </details>
  );
}

