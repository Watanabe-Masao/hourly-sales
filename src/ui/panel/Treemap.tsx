// 内訳のツリーマップ（面積＝金額または数量）
import { useEffect, useRef, useState } from 'react';
import { squarify } from '../../lib/scope';

export type TmItem = { id: number | null; name: string; v: number; color: string };

export function Treemap({ items, hl, onTap, fmt, height = 200 }: {
  items: TmItem[]; hl: number | null; onTap: (id: number) => void; fmt: (v: number) => string; height?: number;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(320);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(el.clientWidth || 320));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const T = items.reduce((a, b) => a + b.v, 0);
  const rects = T ? squarify(items.map((x) => ({ ...x, a: (x.v / T) * w * height })), 0, 0, w, height) : [];
  return (
    <div className="tm" ref={box} style={{ height }}>
      {!T && <p className="mut pad">この範囲の売上はありません</p>}
      {rects.map((r, i) => {
        const p = r.v / T, pc = (p * 100).toFixed(p < 0.1 ? 1 : 0) + '%';
        const big = r.w > 60 && r.h > 54, mid = r.w > 34 && r.h > 20;
        return (
          <button key={r.id ?? 'o' + i} className="tl" disabled={r.id == null} aria-label={`${r.name} ${pc}`}
            onClick={() => r.id != null && onTap(r.id)}
            style={{ left: r.x, top: r.y, width: r.w, height: r.h, background: r.color, opacity: hl != null && r.id !== hl ? 0.25 : 1 }}>
            {big ? <><b>{r.name}</b><span>{pc}<br />{fmt(r.v)}</span></> : mid ? <span>{pc}</span> : null}
          </button>
        );
      })}
    </div>
  );
}
