// 表の設定。下から出る低いシートで、表が見えたまま、選ぶたびにすぐ変わる。
//  ・範囲（店・日付・時間帯）は上の帯、部門〜商品の選び方と行は上の「条件」の1行、比べるは上のモードにあるので、ここには置かない（同じ入口を2か所に置かない）。置くのは見え方だけ：数字・単位・細かい表示
//  ・番号や説明の文は置かない（好きな所だけ替えるもので、手順ではない）
//  ・別の見方への入口は置かない（推移は、グラフの「日別」の下にある）
import { DISC_DEF, LAST_DEF } from '../lib/fmt';
import { useState, type ReactNode } from 'react';
import { useApp, type View } from '../state/store';
import { Shell } from './Shell';

/** 横に並べてその場で選ぶ。off は選べないもの */
function Seg<T extends string | number>({ label, items, value, onPick, off = [] }: { label: string; items: [T, string][]; value: T | null; onPick: (v: T) => void; off?: T[] }) {
  return (
    <div className="tsr" role="group" aria-label={label}>
      <span aria-hidden="true">{label}</span>
      <div className="tsg">{items.map(([k, l]) => <button key={String(k)} aria-pressed={k === value} disabled={off.includes(k)} onClick={() => onPick(k)}>{l}</button>)}</div>
    </div>
  );
}
function Link({ children, note, onClick, open }: { children: ReactNode; note?: string; onClick: () => void; open?: boolean }) {
  return <button className="tsl" aria-expanded={open} onClick={onClick}><span>{children}{note && <small>{note}</small>}</span><i aria-hidden="true">{open == null ? '›' : open ? '▴' : '▾'}</i></button>;
}

const SUBS: [View['sub'], string][] = [['none', 'なし'], ['a', '金額'], ['q', '数量'], ['p', '単価'], ['d', '値引'], ['l', '最終販売']];

export function TableSettings({ page, onClose, onCheck, onGroups }: {
  /** グラフ・日×時間帯・売り切れを開いている間：その見方で効くもの（金額／数量・単位）だけを出す */ page: boolean;
  onClose: () => void;
  /** 集計から外す行を選ぶ */ onCheck: () => void;
  /** 同じ単品をまとめる（まとめた単品・候補） */ onGroups: () => void;
}) {
  const v = useApp((s) => s.v);
  const set = useApp((s) => s.set);
  const [more, setMore] = useState(false);
  const unit = <Seg label="単位" items={[['k', '千円'], ['y', '円']]} value={v.unit} onPick={(x) => set({ unit: x })} />;
  if (page)
    return (
      <Shell low titleId="tst" title={<b id="tst">表示の設定</b>} sub="" onClose={onClose}>
        <Seg label="数字" items={[['a', '金額'], ['q', '数量']] as [View['metric'], string][]} value={v.metric === 'q' ? 'q' : 'a'} onPick={(x) => set({ metric: x })} />
        {unit}
      </Shell>
    );
  const sub = v.sub === v.metric ? 'none' : v.sub, sub2 = v.sub2 === v.metric || v.sub2 === v.sub ? 'none' : v.sub2;
  return (
    <Shell low titleId="tst" title={<b id="tst">表の設定</b>} sub="" onClose={onClose}>
      <Seg label="数字" items={[['a', '金額'], ['q', '数量'], ['p', '単価'], ['d', '値引']] as [View['metric'], string][]} value={v.metric} onPick={(x) => set({ metric: x })} />
      <Link onClick={onCheck}>集計から外す行を選ぶ</Link>
      <Link onClick={onGroups}>同じ単品をまとめる</Link>
      <Link note="下の小さい数字・単位・最終販売" open={more} onClick={() => setMore(!more)}>細かい表示</Link>
      {more && (
        <div className="tsm">
          <h4>下の小さい数字（左）</h4>
          <div className="opts">{SUBS.map(([k, l]) => <button key={k} aria-pressed={k === sub} disabled={k !== 'none' && k === v.metric} onClick={() => set({ sub: k })}>{l}</button>)}</div>
          <h4>下の小さい数字（右）</h4>
          <div className="opts">{SUBS.map(([k, l]) => <button key={k} aria-pressed={k === sub2} disabled={k !== 'none' && (k === v.metric || k === v.sub)} onClick={() => set({ sub2: k })}>{l}</button>)}</div>
          <h4>大きい数字</h4>
          <div className="opts"><button aria-pressed={v.metric === 'l'} onClick={() => set({ metric: v.metric === 'l' ? 'a' : 'l' })}>最終販売（最後に売れた時台）</button></div>
          {v.metric === 'l' && <p className="note">{LAST_DEF}</p>}
          {unit}
          <p className="note">{DISC_DEF}</p>
        </div>
      )}
    </Shell>
  );
}
