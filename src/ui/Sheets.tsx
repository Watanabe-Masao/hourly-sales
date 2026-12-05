// 下のナビから開く選択シート（店舗・期間・時間帯・列・表示）
import type { ReactNode } from 'react';
import { useApp, type View } from '../state/store';

export type SheetKind = 'store' | 'axis' | 'show' | null;

function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <div className="sh on">
      <div className="bd" onClick={onClose} />
      <div className="pn" role="dialog" aria-label={title}>
        <div className="shh"><b>{title}</b><button className="ib" onClick={onClose} aria-label="閉じる">×</button></div>
        <div className="shb">{children}</div>
      </div>
    </div>
  );
}

function Opts<T extends string | number>({ items, value, onPick }: { items: [T, string][]; value: T; onPick: (v: T) => void }) {
  return <div className="opts">{items.map(([k, l]) => <button key={String(k)} aria-pressed={k === value} onClick={() => onPick(k)}>{l}</button>)}</div>;
}

export function Sheets({ kind, onClose }: { kind: SheetKind; onClose: () => void }) {
  const ds = useApp((s) => s.ds)!;
  const v = useApp((s) => s.v);
  const set = useApp((s) => s.set);
  if (!kind) return null;
  const pick = (p: Partial<View>, close = true) => { set(p); if (close) onClose(); };
  if (kind === 'store')
    return <Sheet title="店舗" onClose={onClose}><Opts items={[[-1, '全店'] as [number, string], ...ds.stores.map((s, i) => [i, `${s}店`] as [number, string])]} value={v.store} onPick={(x) => pick({ store: x, axis: x >= 0 && v.axis === 'store' ? 'date' : v.axis })} /></Sheet>;
  if (kind === 'axis')
    return <Sheet title="列（横に並べるもの）" onClose={onClose}><Opts items={[['date', '日別'], ['hour', '時間帯'], ['store', '店舗']] as [View['axis'], string][]} value={v.axis} onPick={(x) => pick({ axis: x, store: x === 'store' ? -1 : v.store })} /></Sheet>;
  if (kind === 'show')
    return (
      <Sheet title="表示" onClose={onClose}>
        <h4>指標</h4><Opts items={[['a', '金額'], ['q', '数量'], ['p', '単価'], ['d', '値引']] as [View['metric'], string][]} value={v.metric} onPick={(x) => pick({ metric: x }, false)} />
        <h4>金額の単位</h4><Opts items={[['k', '千円'], ['y', '円']] as ['k' | 'y', string][]} value={v.unit} onPick={(x) => pick({ unit: x }, false)} />
      </Sheet>
    );
  return null;
}
