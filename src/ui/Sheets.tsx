import { useId } from 'react';
import { Shell } from './Shell';
import { useTarget } from './target';
// 上の帯から開く選択シート（店）。日付・時間帯は Calendar、列・行・数字は TableSettings、並べる相手は CmpSheet
import type { ReactNode } from 'react';
import { useApp, type View } from '../state/store';

export type SheetKind = 'store' | null;

/** 小さなシートも共通の枠（Escape で閉じる・フォーカスを中に）を使う */
function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const id = useId();
  return <Shell titleId={id} title={<b id={id}>{title}</b>} sub="" onClose={onClose}>{children}</Shell>;
}

/** off：選べない（灰色）にするもの。主に選んだものは副に、副左に選んだものは副右に出さない */
function Opts<T extends string | number>({ items, value, onPick, off = [] }: { items: [T, string][]; value: T; onPick: (v: T) => void; off?: T[] }) {
  return <div className="opts">{items.map(([k, l]) => { const dis = k !== 'none' && off.includes(k); return <button key={String(k)} aria-pressed={k === value} disabled={dis} title={dis ? 'ほかの欄で選んでいます' : undefined} onClick={() => onPick(k)}>{l}</button>; })}</div>;
}

export function Sheets({ kind, onClose }: { kind: SheetKind; onClose: () => void }) {
  const ds = useApp((s) => s.ds)!;
  const tg = useTarget();
  const { v, set } = tg;
  if (!kind) return null;
  const pick = (p: Partial<View>, close = true) => { set(p); if (close) onClose(); };
  if (kind === 'store')
    return <Sheet title="店" onClose={onClose}><Opts items={[[-1, '全店'] as [number, string], ...ds.stores.map((s, i) => [i, `${s}店`] as [number, string])]} value={v.store} onPick={(x) => pick({ store: x, axis: x >= 0 && v.axis === 'store' ? 'date' : v.axis })} /></Sheet>;
  return null;
}
