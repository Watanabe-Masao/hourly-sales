// 長押しのプレビュー：上にカード（左右にスワイプでページ）、下に操作メニュー。
// カードのページと下のメニューは同じ並び（いま見ているページの項目に「プレビュー中」）。
import { selLabel } from '../lib/datesel';
import { NEG_NOTE } from '../lib/net';
import { dash, discRate, pct, pctFine, price, reachAt, shapeOk, shareBy } from '../lib/metrics';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useSql } from '../data/useSql';
import { useApp, useCond, LV } from '../state/store';
import { money, fmtInt } from '../lib/fmt';
import {
  ancestors, itemRankSql, itemTopStoreSql, matrixSql, nodeHoursSql, nodeName, panelSql, parentOf, shapePanel, sumArrays, sumAt, byKid,
  type Node, type Row, type Scope,
} from '../lib/scope';
import { trendDates } from '../lib/stockout';
import { hLabel, hn } from '../lib/period';
import { SoTrend, useItemTrend } from './SoTrend';
import { buzz } from './useSwipe';
import { toast } from './toast';
import { useHintOnce } from './hint';

export type PeekActions = {
  cell: (sc: Scope) => void;
  drill: (n: Node) => void;
  matrix: (sc: Scope) => void;
  ranking: (n: Node) => void;
  stockout: (item: number, store: number) => void;
  /** これと比べる（今見ている項目と、この項目を「比べる」タブで比べる） */ compare?: (n: Node) => void;
};
type Page = { ic: string; lb: string; menu: string; go: string; act: () => void; body: ReactNode };

const MI: Record<string, string> = {
  clock: 'M12 4a8 8 0 1 0 0 16a8 8 0 1 0 0-16M12 8v4l3 2', warn: 'M12 4l9 16H3zM12 10v4M12 17v.5', in: 'M9 6l6 6-6 6',
  chart: 'M5 19V11M10 19V5M15 19v-6M20 19V9', grid: 'M4 4h16v16H4zM4 10h16M4 15h16M10 4v16', rank: 'M4 6h16M4 12h10M4 18h6',
  copy: 'M8 8h12v12H8zM16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3',
};

export function Peek({ sc, label, pdates, onClose, act }: {
  sc: Scope; label?: string; pdates: number[]; onClose: () => void; act: PeekActions;
}) {
  const ds = useApp((s) => s.ds)!;
  const v = useApp((s) => s.v);
  const cond = useCond();
  const n = sc.node, mi = v.metric === 'q' ? 0 : 1;
  const ps = useMemo(() => panelSql(ds, sc, sc.sel.dates, cond), [ds, sc, cond]);
  const A = useSql([ps.kidsH, ps.kidsD, ps.tot], ([a, b, t]) => shapePanel(ds, sc, a as unknown as Row[], b as unknown as Row[], (t[0] || {}) as Record<string, number>));
  const P = useSql(n[0] >= 0 ? [nodeHoursSql(ds, parentOf(ds, n), sc, cond)] : null, ([r]) => sumArrays(byKid(ds, r as unknown as Row[], 'h'), ds.hours.length));
  const M = useSql(sc.sel.dates.length > 1 || sc.hours.length > 1 ? [matrixSql(ds, n, sc, cond)] : null, ([r]) => r.map((x) => ({ d: Number(x.d), h: Number(x.x), a: Number(x.a) })));
  const R = useSql(n[0] < 2 ? [itemRankSql(ds, n, sc, cond)] : null, ([r]) => r.map((x) => ({ k: Number(x.k), v: Number(x.v), n: Number(x.n) })));
  const T = useSql(n[0] === 3 && sc.store < 0 ? [itemTopStoreSql(n[1], pdates)] : null, ([r]) => (r[0] ? Number(r[0].store) : 0));
  const st = n[0] === 3 ? (sc.store >= 0 ? sc.store : T.data) : null;
  const tds = useMemo(() => (n[0] === 3 && pdates.length ? trendDates(pdates, pdates[pdates.length - 1], ds.dates.length) : []), [n, pdates, ds]);
  const TR = useItemTrend(st ?? null, n[0] === 3 ? n[1] : null, tds);

  const [pi, setPi] = useState(0);
  useHintOnce('pk');
  const strip = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const dragged = useRef(false);

  const name = label ?? nodeName(ds, n);
  const code = n[0] === 3 ? ds.levels[3][n[1]][2] : '';
  const trail = ancestors(ds, n).slice(1).map((a) => nodeName(ds, a)).join(' › ');
  const when = `${sc.store < 0 ? '全店' : ds.stores[sc.store] + '店'}・${selLabel(ds, sc.sel)}・${hLabel(sc.hours, ds.hours)}`;

  const pages: Page[] = [];
  const d = A.data;
  if (d) {
    const c = d.cell, hIdx = ds.hours.map((h, i) => (sc.hours.includes(h) ? i : -1)).filter((i) => i >= 0);
    const sh = (a: number, b: number, ok: boolean) => pctFine(shareBy(a, b, ok));
    const mx = Math.max(1, ...d.byH.map((x) => x[1]));
    const kidAll = n[0] < 3 ? [...d.kidsH.entries()].map(([k, H]) => [k, sumAt(H, hIdx)[1]] as const) : [];
    const kidsOk = !kidAll.some((x) => x[1] < 0);
    const kids = kidAll.filter((x) => x[1] > 0).sort((a, b) => b[1] - a[1]);
    const kidRow = (k: number, _x: number, i: number | null, w: number, right: string) => (
      <div key={k} data-k={k} onClick={(e) => { e.stopPropagation(); if (!dragged.current) { onClose(); act.cell({ ...sc, node: [d.CL, k] }); } }}>
        <span>{i != null && <i>{i + 1}</i>}{ds.levels[d.CL][k][0]}</span><b>{right}</b><em><i style={{ width: `${(w * 100).toFixed(1)}%` }} /></em>
      </div>
    );
    const dr = discRate(c);
    pages.push({ ic: 'chart', lb: '概要', menu: 'グラフを開く', go: 'タップでグラフへ', act: () => act.cell(sc), body: (
      <>
        <div className="pkg">
          <div><span>金額</span><b>{money(c[1], v.unit)}</b></div><div><span>数量</span><b>{fmtInt(c[0])}点</b></div>
          <div><span>単価</span><b>{dash(price(c[0], c[1]), (x) => fmtInt(x) + '円')}</b></div>
          <div><span>{n[0] < 0 ? '値引率' : '全体比'}</span><b>{n[0] < 0 ? pct(dr, { digits: 1 }) : sh(c[1], d.allT[1], d.allOk)}</b></div>
        </div>
        <div className="pkh" aria-hidden="true">{d.byH.map((x, k) => <i key={k} className={hIdx.includes(k) ? '' : 'x'} style={{ height: `${Math.max(2, Math.round((x[1] / mx) * 100))}%` }} />)}</div>
        <div className="pkx"><span>{ds.hours[0]}時</span><span>時間別（{hLabel(sc.hours, ds.hours)}）</span><span>{ds.hours[ds.hours.length - 1]}時</span></div>
        {kids.length > 0 && <div className="pkk">{kids.slice(0, 3).map(([k, x]) => kidRow(k, x, null, c[1] > 0 ? Math.min(1, x / c[1]) : 0, sh(x, c[1], kidsOk)))}</div>}
      </>
    ) });
    // 時間帯：何時までに何%（親と比べて）
    {
      const me = d.byH.map((x) => x[mi]), par = P.data?.map((x) => x[mi]) ?? null;
      const pn = n[0] >= 0 ? nodeName(ds, parentOf(ds, n)) : '';
      const W = 320, Lx = 28, Rx = 6, Tt = 6, B = 18, Ht = 130, NH = ds.hours.length;
      const x = (k: number) => Lx + ((W - Lx - Rx) * k) / Math.max(1, NH - 1), y = (q: number) => Tt + (Ht - Tt - B) * (1 - q);
      const cum = (a: number[]) => { const t = a.reduce((p, q) => p + q, 0) || 1; let s = 0; return a.map((q) => (s += q) / t); };
      const r5 = reachAt(me, 0.5), r8 = reachAt(me, 0.8), p5 = par ? reachAt(par, 0.5) : null, dif = p5 != null && r5 != null ? r5 - p5 : null;
      pages.push({ ic: 'clock', lb: '時間帯', menu: '', go: 'タップでグラフへ', act: () => act.cell(sc), body: (
        <>
          <p className="pkl">何時までに何%売れたか{par ? `（点線＝${pn}全体）` : ''}</p>
          <svg className="tsv" viewBox={`0 0 ${W} ${Ht}`} aria-hidden="true">
            {[0, 0.5, 0.8, 1].map((q) => <g key={q}><line x1={Lx} x2={W - Rx} y1={y(q)} y2={y(q)} className="tg" strokeDasharray={q === 0.5 || q === 0.8 ? '3 3' : undefined} /><text x={Lx - 3} y={y(q) + 3} textAnchor="end" className="tax">{q * 100}%</text></g>)}
            {ds.hours.map((h, k) => (k % 2 ? null : <text key={h} x={x(k)} y={Ht - 4} textAnchor="middle" className="tax">{h}</text>))}
            {par && shapeOk(par) && <polyline points={cum(par).map((q, k) => `${x(k)},${y(q)}`).join(' ')} fill="none" stroke="var(--mut)" strokeWidth={1.5} strokeDasharray="4 3" />}
            {shapeOk(me) && <polyline points={cum(me).map((q, k) => `${x(k)},${y(q)}`).join(' ')} fill="none" stroke="#ff7a45" strokeWidth={2.5} strokeLinejoin="round" />}
          </svg>
          <div className="pkg" style={{ marginTop: 6 }}>
            <div><span>半分に届く</span><b>{r5 != null ? hn(ds.hours[r5]) : '—'}</b></div>
            <div><span>8割に届く</span><b>{r8 != null ? hn(ds.hours[r8]) : '—'}</b></div>
            <div style={{ gridColumn: 'span 2' }}><span>{par ? pn + '全体と比べて' : '　'}</span><b>{dif == null ? '—' : dif === 0 ? '同じ' : dif < 0 ? `${-dif}時間早い` : `${dif}時間遅い`}</b></div>
          </div>
          {!shapeOk(me) && me.some((q) => q < 0) && <p className="pkl">{NEG_NOTE}</p>}
        </>
      ) });
    }
    if (kids.length && n[0] < 3) {
      const top = kids.slice(0, 8), mk = top[0][1];
      pages.push({ ic: 'in', lb: n[0] < 0 || label ? '中身の一覧' : '中を見る', menu: n[0] < 0 || label ? '' : '中を見る', go: n[0] < 0 || label ? 'タップでグラフへ' : `タップで${name}の中へ`,
        act: n[0] < 0 || label ? () => act.cell(sc) : () => act.drill(n), body: (
          <><p className="pkl">{LV[d.CL]}別　{kids.length}件{kids.length > 8 ? '（上位8）' : ''}</p>
            <div className="pkr">{top.map(([k, x], i) => kidRow(k, x, i, x / mk, money(x, v.unit)))}</div></>
        ) });
    }
  }
  if (M.data && M.data.length) {
    const hh = [...new Set(M.data.map((x) => x.h))].sort((a, b) => a - b), dd = sc.sel.dates;
    const mm = Math.max(1, ...M.data.map((x) => x.a));
    const at = new Map(M.data.map((x) => [x.d + '|' + x.h, x.a]));
    pages.push({ ic: 'grid', lb: '日×時間帯', menu: '日×時間帯で見る', go: 'タップで日×時間帯へ', act: () => act.matrix(sc), body: (
      <><p className="pkl">濃いほど売れている（金額）</p>
        <div className="pmx" style={{ gridTemplateColumns: `44px repeat(${hh.length}, minmax(0, 1fr))` }}>
          <span />{hh.map((h, i) => <span key={h} className="ph">{i % 3 === 0 ? h : ''}</span>)}
          {dd.slice(0, 31).map((x) => [<span key={'d' + x} className="pd">{ds.dates[x].label.replace(/^\d+\//, '')}</span>,
            ...hh.map((h) => { const a = at.get(x + '|' + h) || 0; return <i key={x + '|' + h} style={{ opacity: a > 0 ? (0.1 + 0.9 * Math.pow(a / mm, 1.3)).toFixed(2) : 0 }} />; })])}
        </div>
        {dd.length > 31 && <p className="pkl">（先頭の31日だけ）</p>}</>
    ) });
  }
  if (R.data && R.data.length) {
    const top = R.data, mk = top[0].v;
    pages.push({ ic: 'rank', lb: '商品ランキング', menu: 'この中の商品ランキング', go: 'タップで商品ランキングへ', act: () => act.ranking(n), body: (
      <><p className="pkl">商品 {top[0].n}件の上位</p>
        <div className="pkr">{top.map((x, i) => (
          <div key={x.k} onClick={(e) => { e.stopPropagation(); if (!dragged.current) { onClose(); act.cell({ ...sc, node: [3, x.k] }); } }}>
            <span><i>{i + 1}</i>{ds.levels[3][x.k][0]}</span><b>{money(x.v, v.unit)}</b><em><i style={{ width: `${((x.v / mk) * 100).toFixed(1)}%` }} /></em>
          </div>))}</div></>
    ) });
  }
  if (n[0] === 3 && st != null && TR.data) {
    pages.push({ ic: 'warn', lb: '最後の販売', menu: '売り切れの疑い一覧', go: 'タップで売り切れの疑いの一覧', act: () => act.stockout(n[1], st), body: (
      <div className="pktr"><SoTrend ds={ds} name={name} store={ds.stores[st]} pts={TR.data} /></div>
    ) });
  }

  const cur = Math.min(pi, Math.max(0, pages.length - 1));
  // ページ：左右にスワイプ（端では少しだけ動く）
  const go = (i: number, anim = true) => {
    const s = strip.current; if (!s) return;
    s.style.transition = anim ? 'transform .26s cubic-bezier(.2,.9,.3,1)' : 'none';
    s.style.transform = `translateX(${-i * 100}%)`;
    setPi(i);
  };
  useEffect(() => { go(cur, false); }, [pages.length]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const el = card.current; if (!el) return;
    let sw: { x: number; y: number; on: boolean; t: number; dx: number } | null = null;
    const down = (e: PointerEvent) => { if ((e.target as HTMLElement).closest('.pkt,.pkx2')) return; sw = { x: e.clientX, y: e.clientY, on: false, t: performance.now(), dx: 0 }; dragged.current = false; };
    const move = (e: PointerEvent) => {
      if (!sw) return;
      const dx = e.clientX - sw.x, dy = e.clientY - sw.y;
      if (!sw.on) { if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) { sw = null; return; } if (Math.abs(dx) > 8) { sw.on = true; dragged.current = true; } else return; }
      const s = strip.current!, i = pageRef.current, N = countRef.current;
      const edge = (i === 0 && dx > 0) || (i === N - 1 && dx < 0);
      s.style.transition = 'none'; s.style.transform = `translateX(calc(${-i * 100}% + ${edge ? dx * 0.3 : dx}px))`; sw.dx = dx;
    };
    const up = () => {
      if (!sw) return; const w = sw; sw = null; if (!w.on) return;
      const width = el.querySelector('.pkv')?.clientWidth || 300, vel = w.dx / Math.max(16, performance.now() - w.t);
      const i = pageRef.current, N = countRef.current;
      const goNext = Math.abs(w.dx) > width * 0.25 || Math.abs(vel) > 0.4;
      const ni = goNext ? i + (w.dx < 0 ? 1 : -1) : i;
      const ok = ni >= 0 && ni < N;
      if (ok && ni !== i) buzz();
      go(ok ? ni : i);
      setTimeout(() => { dragged.current = false; }, 60);
    };
    el.addEventListener('pointerdown', down);
    document.addEventListener('pointermove', move, { passive: true });
    document.addEventListener('pointerup', up);
    return () => { el.removeEventListener('pointerdown', down); document.removeEventListener('pointermove', move); document.removeEventListener('pointerup', up); };
  }, []);
  const pageRef = useRef(cur); pageRef.current = cur;
  const countRef = useRef(pages.length); countRef.current = pages.length;
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); onClose(); }
      if (e.key === 'ArrowRight' && cur < pages.length - 1) go(cur + 1);
      if (e.key === 'ArrowLeft' && cur > 0) go(cur - 1);
    };
    document.addEventListener('keydown', k, true);
    return () => document.removeEventListener('keydown', k, true);
  });
  useEffect(() => { card.current?.focus(); }, []);
  // カードの高さは今のページに合わせる
  useEffect(() => {
    const p = strip.current?.children[cur] as HTMLElement | undefined, vv = strip.current?.parentElement;
    if (p && vv) vv.style.height = p.offsetHeight + 'px';
  });

  const copyTxt = code ? `${name}\t${code}` : name;
  // メニューは行き先ごとに1つ（同じ行き先のページ＝時間帯・中身の一覧はグラフと同じなので、メニューには出さない。カードは残す）
  const menu: [string, string, () => void, number][] = pages.map((p, i): [string, string, () => void, number] => [p.ic, p.menu, p.act, i]).filter((x) => x[1]);
  if (act.compare && n[0] >= 0) menu.push(['chart', 'これと比べる', () => act.compare!(n), -2]);
  menu.push(['copy', code ? '名前とJANをコピー' : '名前をコピー', () => {
    navigator.clipboard?.writeText(copyTxt).then(() => toast('コピーしました'), () => toast('コピーできませんでした'));
  }, -1]);

  return (
    <div className="pk on" role="dialog" aria-modal="true" aria-label={`${name}のプレビュー`}>
      <div className="pkbd" onClick={onClose} />
      <div className="pkw">
        <div className="pkc" ref={card} tabIndex={-1} onClick={() => { if (dragged.current || !pages[cur]) return; onClose(); pages[cur].act(); }}>
          <button className="ib pkx2" aria-label="閉じる" onClick={(e) => { e.stopPropagation(); onClose(); }}>×</button>
          <h3>{name}</h3>
          <p className="pks">{[trail, code].filter(Boolean).join('・') || when}{trail || code ? <><br />{when}</> : null}</p>
          {!pages.length ? <p className="mut">集計中…</p> : (
            <>
              <div className="pkt" role="tablist">{pages.map((p, i) => <button key={p.lb} role="tab" aria-selected={i === cur} onClick={(e) => { e.stopPropagation(); go(i); }}>{p.lb}</button>)}</div>
              <div className="pkv"><div className="pks2" ref={strip}>{pages.map((p, i) => (
                <section key={p.lb} className="pkp" aria-hidden={i !== cur}>{p.body}<div className="pkgo">{p.go} ›</div></section>
              ))}</div></div>
              {pages.length > 1 && <div className="pkd" aria-hidden="true">{pages.map((p, i) => <i key={p.lb} className={i === cur ? 'on' : ''} />)}</div>}
            </>
          )}
        </div>
        <div className="pkm" role="menu">
          {menu.map(([ic, l, f, i]) => (
            <button key={l} role="menuitem" className={i === cur ? 'cur' : ''} onClick={() => { if (i !== -1) onClose(); f(); }}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d={MI[ic]} /></svg><span>{l}</span>{i === cur && <em className="pkme">プレビュー中</em>}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

