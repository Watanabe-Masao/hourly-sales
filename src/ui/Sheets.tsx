import { useId } from 'react';
import { Shell } from './Shell';
import { useTarget } from './target';
// 下のナビから開く選択シート（店舗・期間・時間帯・列・表示）
import { DISC_DEF } from '../lib/fmt';
import { CMP_LABEL } from '../lib/compare';
import type { ReactNode } from 'react';
import { useApp, type View } from '../state/store';

export type SheetKind = 'store' | 'axis' | 'show' | 'cmp' | null;

/** 小さなシートも共通の枠（Escape で閉じる・フォーカスを中に）を使う */
function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const id = useId();
  return <Shell titleId={id} title={<b id={id}>{title}</b>} sub="" onClose={onClose}>{children}</Shell>;
}

/** off：選べない（灰色）にするもの。主に選んだものは副に、副左に選んだものは副右に出さない */
function Opts<T extends string | number>({ items, value, onPick, off = [] }: { items: [T, string][]; value: T; onPick: (v: T) => void; off?: T[] }) {
  return <div className="opts">{items.map(([k, l]) => { const dis = k !== 'none' && off.includes(k); return <button key={String(k)} aria-pressed={k === value} disabled={dis} title={dis ? 'ほかの欄で選んでいます' : undefined} onClick={() => onPick(k)}>{l}</button>; })}</div>;
}
const SUBS: [View['sub'], string][] = [['none', 'なし'], ['a', '金額'], ['q', '数量'], ['p', '単価'], ['d', '値引'], ['l', '最終販売']];

export function Sheets({ kind, onClose }: { kind: SheetKind; onClose: () => void }) {
  const ds = useApp((s) => s.ds)!;
  const tg = useTarget();
  const { v, set } = tg;
  if (!kind) return null;
  const pick = (p: Partial<View>, close = true) => { set(p); if (close) onClose(); };
  if (kind === 'store')
    return <Sheet title="店舗" onClose={onClose}><Opts items={[[-1, '全店'] as [number, string], ...ds.stores.map((s, i) => [i, `${s}店`] as [number, string])]} value={v.store} onPick={(x) => pick({ store: x, axis: x >= 0 && v.axis === 'store' ? 'date' : v.axis })} /></Sheet>;
  if (kind === 'axis')
    return <Sheet title="列（横に並べるもの）" onClose={onClose}><Opts items={[['date', '日別'], ['hour', '時間帯'], ['store', '店舗']] as [View['axis'], string][]} value={v.axis} onPick={(x) => pick({ axis: x, store: x === 'store' ? -1 : v.store })} /></Sheet>;
  if (kind === 'cmp')
    return (
      <Sheet title="比較" onClose={onClose}>
        <Opts items={(['off', 'day', 'wk', 'dow'] as const).map((k) => [k, CMP_LABEL[k]] as [View['cmp'], string])} value={v.cmp} onPick={(x) => pick({ cmp: x })} />
        <p className="note">合計の列と上の数字に、比べる日との増減（＋／−）を出します。前日＝1日前、前週＝7日前（同じ曜日）と比べ、同じ店で両方の日がそろった分だけで増減を出します（主が最終販売のときは出しません）。同曜日推移＝②日付の最後の日と同じ曜日の日を、さかのぼって並べます（最大13週。合計はその曜日の日だけ）。</p>
      </Sheet>
    );
  if (kind === 'show')
    return (
      <Sheet title="表示" onClose={onClose}>
        <h4>主（マスの大きな数字）</h4><Opts items={[['a', '金額'], ['q', '数量'], ['p', '単価'], ['d', '値引'], ['l', '最終販売']] as [View['metric'], string][]} value={v.metric} onPick={(x) => pick({ metric: x }, false)} />
        <h4>副左（マスの下の小さな数字・左）</h4><Opts items={SUBS} value={v.sub === v.metric ? 'none' : v.sub} off={[v.metric]} onPick={(x) => pick({ sub: x }, false)} />
        <h4>副右（マスの下の小さな数字・右）</h4><Opts items={SUBS} value={v.sub2 === v.metric || v.sub2 === v.sub ? 'none' : v.sub2} off={[v.metric, v.sub]} onPick={(x) => pick({ sub2: x }, false)} />
        <p className="note">{v.metric === 'l'
          ? `最終販売＝その日に売れた最後の時台（部門・ライン・クラスは、中の商品のうち最後）。日別の列はその日（全店なら遅い店）、合計と店の列は日の中央値。営業時間や在庫は取り込んでいないので、閉店・欠品とは限りません。${v.axis === 'hour' ? '列が時間帯のときは出せません（列を日別か店舗に）。' : ''}`
          : DISC_DEF}</p>
        <h4>金額の単位</h4><Opts items={[['k', '千円'], ['y', '円']] as ['k' | 'y', string][]} value={v.unit} onPick={(x) => pick({ unit: x }, false)} />
      </Sheet>
    );
  return null;
}
