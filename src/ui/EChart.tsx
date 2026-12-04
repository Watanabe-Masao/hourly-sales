// ECharts を React で使うための小さな部品（使う部品だけ読み込んで軽くする）
import { useEffect, useRef } from 'react';
import * as echarts from 'echarts/core';
import { BarChart, LineChart } from 'echarts/charts';
import { GridComponent, TooltipComponent, MarkLineComponent, MarkAreaComponent } from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';
import type { EChartsCoreOption } from 'echarts/core';

echarts.use([BarChart, LineChart, GridComponent, TooltipComponent, MarkLineComponent, MarkAreaComponent, CanvasRenderer]);

/** move＝なぞっている途中、end＝なぞり終わり（範囲を決める）、tap＝タップ（読み出すだけ）、cancel＝取りやめ */
export type PickPhase = 'move' | 'end' | 'tap' | 'cancel';
export type ClickInfo = { dataIndex: number; seriesIndex: number; seriesId?: string };

/**
 * pick を渡すと、棒をタップ・横になぞって範囲を選べる。
 * 縦に動かしたときはページのスクロールに任せる（指の向きで判断）。
 */
export function EChart({ option, height = 200, onClick, pick }: {
  option: EChartsCoreOption; height?: number;
  onClick?: (p: ClickInfo) => void;
  pick?: (lo: number, hi: number, phase: PickPhase) => void;
}) {
  const el = useRef<HTMLDivElement>(null);
  const inst = useRef<echarts.ECharts | null>(null);
  const clickRef = useRef(onClick);
  clickRef.current = onClick;
  const pickRef = useRef(pick);
  pickRef.current = pick;

  useEffect(() => {
    const box = el.current;
    if (!box) return;
    const c = echarts.init(box, undefined, { renderer: 'canvas' });
    inst.current = c;
    c.on('click', (p) => { if (!pickRef.current) clickRef.current?.(p as unknown as ClickInfo); });
    const ro = new ResizeObserver(() => c.resize());
    ro.observe(box);

    // なぞって範囲を選ぶ
    let st: { a: number; b: number; x0: number; y0: number; pend: boolean; shown?: boolean } | null = null;
    const idx = (e: PointerEvent) => {
      const r = box.getBoundingClientRect();
      const n = ((c.getOption() as { xAxis?: { data?: unknown[] }[] }).xAxis?.[0]?.data?.length) || 1;
      const got = c.convertFromPixel({ gridIndex: 0 }, [e.clientX - r.left, Math.min(e.clientY - r.top, box.clientHeight / 2)]) as unknown as number[];
      let v = Array.isArray(got) ? Number(got[0]) : Number(got);
      if (!Number.isFinite(v)) v = ((e.clientX - r.left) / r.width) * n; // 念のため：幅から割り出す
      return Math.max(0, Math.min(n - 1, Math.round(v)));
    };
    const down = (e: PointerEvent) => { if (!pickRef.current) return; const k = idx(e); st = { a: k, b: k, x0: e.clientX, y0: e.clientY, pend: true }; };
    const move = (e: PointerEvent) => {
      if (!st) return;
      if (st.pend) {
        const dx = Math.abs(e.clientX - st.x0), dy = Math.abs(e.clientY - st.y0);
        if (dy > 10 && dy > dx) { st = null; return; }
        if (dx < 6) return;
        st.pend = false;
        try { box.setPointerCapture(e.pointerId); } catch { /* 無視 */ }
      }
      const k = idx(e);
      // 同じ棒の上で動いているあいだは何もしない（描き直しを増やさない）
      if (k !== st.b || !st.shown) { st.b = k; st.shown = true; pickRef.current?.(Math.min(st.a, st.b), Math.max(st.a, st.b), 'move'); }
    };
    const up = () => { if (!st) return; const s = st; st = null; pickRef.current?.(Math.min(s.a, s.b), Math.max(s.a, s.b), s.pend ? 'tap' : 'end'); };
    const cancel = () => { if (st && !st.pend) pickRef.current?.(-1, -1, 'cancel'); st = null; };
    box.addEventListener('pointerdown', down);
    box.addEventListener('pointermove', move);
    box.addEventListener('pointerup', up);
    box.addEventListener('pointercancel', cancel);
    return () => {
      box.removeEventListener('pointerdown', down); box.removeEventListener('pointermove', move);
      box.removeEventListener('pointerup', up); box.removeEventListener('pointercancel', cancel);
      ro.disconnect(); c.dispose(); inst.current = null;
    };
  }, []);
  useEffect(() => { inst.current?.setOption(option, true); }, [option]);
  return <div ref={el} className={pick ? 'ech pk' : 'ech'} style={{ width: '100%', height }} />;
}
