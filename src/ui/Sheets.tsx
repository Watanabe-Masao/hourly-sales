import { useId } from 'react';
import { Shell } from './Shell';
import { useTheme, type Theme } from './theme';
// 下のナビから開く選択シート（店舗・期間・時間帯・列・表示）
import { CMP_LABEL } from '../lib/compare';
import { DISC_DEF } from '../lib/fmt';
import type { ReactNode } from 'react';
import { useApp, type View } from '../state/store';

export type SheetKind = 'store' | 'axis' | 'show' | null;

/** 小さなシートも共通の枠（Escape で閉じる・フォーカスを中に）を使う */
function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const id = useId();
  return <Shell titleId={id} title={<b id={id}>{title}</b>} sub="" onClose={onClose}>{children}</Shell>;
}

function Opts<T extends string | number>({ items, value, onPick }: { items: [T, string][]; value: T; onPick: (v: T) => void }) {
  return <div className="opts">{items.map(([k, l]) => <button key={String(k)} aria-pressed={k === value} onClick={() => onPick(k)}>{l}</button>)}</div>;
}

export function Sheets({ kind, onClose }: { kind: SheetKind; onClose: () => void }) {
  const ds = useApp((s) => s.ds)!;
  const theme = useTheme();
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
        <h4>指標</h4><Opts items={[['a', '金額'], ['q', '数量'], ['p', '単価'], ['d', '値引'], ['l', '最終販売']] as [View['metric'], string][]} value={v.metric} onPick={(x) => pick({ metric: x }, false)} />
        <p className="note">{v.metric === 'l'
          ? `最終販売＝その日に売れた最後の時台（部門・ライン・クラスは、中の商品のうち最後）。日別の列はその日（全店なら遅い店）、合計と店の列は日の中央値。店全体の最終販売より2時間以上早いマスは赤。営業時間や在庫は取り込んでいないので、閉店・欠品とは限りません。${v.axis === 'hour' ? '列が時間帯のときは出せません（列を日別か店舗に）。' : ''}`
          : DISC_DEF}</p>
        <h4>比べる期間</h4><Opts items={(['off', 'prev', 'wk'] as const).map((k) => [k, CMP_LABEL[k]] as [View['cmp'], string])} value={v.cmp} onPick={(x) => pick({ cmp: x }, false)} />
        <p className="note">合計の列と上の数字に、比べる期間との増減（＋／−）を出します。</p>
        <h4>画面の明るさ</h4><Opts items={[['auto', '自動（端末に合わせる）'], ['dark', '暗い'], ['light', '明るい']] as [Theme, string][]} value={theme.t} onPick={(x) => theme.set(x)} />
        <h4>金額の単位</h4><Opts items={[['k', '千円'], ['y', '円']] as ['k' | 'y', string][]} value={v.unit} onPick={(x) => pick({ unit: x }, false)} />
      </Sheet>
    );
  return null;
}
