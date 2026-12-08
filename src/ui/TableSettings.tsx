// 表の設定。下から出る低いシートで、表が見えたまま、選ぶたびにすぐ変わる。
//  ・範囲（店・日付・時間帯）は上の帯にあるので、ここには置かない。置くのは見え方だけ：列・行・数字（並べるは、見出しと同じシートを開く）
//  ・選択肢の少ないものは、その場で選ぶ（別の画面へ行かない）。別の画面へ行くのは、選択肢の多い「絞り込み」だけ
//  ・番号や説明の文は置かない（好きな所だけ替えるもので、手順ではない）
//  ・別の見方への入口は置かない（推移は、グラフの「日別」の下にある）
import { DISC_DEF, LAST_DEF } from '../lib/fmt';
import { useState, type ReactNode } from 'react';
import { useApp, rowLevel, LV, type View } from '../state/store';
import { selCount } from '../lib/cond';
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

export function TableSettings({ page, onClose, onCond, onCheck, onGroups, onCmp, cmpName }: {
  /** グラフ・日×時間帯・売り切れを開いている間：その見方で効くもの（金額／数量・単位）だけを出す */ page: boolean;
  onClose: () => void;
  /** 絞り込み（部門〜商品を選ぶ）へ */ onCond: () => void;
  /** 並べる（見出しの「並べる」と同じシート）へ。並べる相手は1か所で選ぶ（前の「対比」は並べると同じ設定で、選べる相手が少なかった） */ onCmp: () => void; cmpName: string;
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
  const row = rowLevel(v), minRow = Math.min(v.path.length, 3);
  // 行にできるのは、開いている階層より下（上へは、上のパンくずで戻る）。商品にしたら売上の多い順に
  const setRow = (l: number) => set(l > v.path.length ? { flat: l, ...(l === 3 && row !== 3 ? { sk: 'tot', sd: 'd' as const, sx: false } : {}) } : { flat: null });
  const sub = v.sub === v.metric ? 'none' : v.sub, sub2 = v.sub2 === v.metric || v.sub2 === v.sub ? 'none' : v.sub2;
  return (
    <Shell low titleId="tst" title={<b id="tst">表の設定</b>} sub="" onClose={onClose}>
      <Seg label="列" items={[['date', '日付'], ['hour', '時間帯'], ['store', '店']] as [View['axis'], string][]} value={v.axis} onPick={(x) => set({ axis: x, store: x === 'store' ? -1 : v.store })} />
      {v.axis === 'date' && <Seg label="日の並べ方" items={[['d', '日ごと'], ['w', '週ごと'], ['m', '月ごと']] as [View['dg'], string][]} value={v.dg ?? 'd'} onPick={(x) => set({ dg: x })} />}
      <Seg label="行" items={LV.map((n, l) => [l, n] as [number, string])} value={row} off={[0, 1, 2, 3].filter((l) => l < minRow)} onPick={setRow} />
      <Seg label="数字" items={[['a', '金額'], ['q', '数量'], ['p', '単価'], ['d', '値引']] as [View['metric'], string][]} value={v.metric} onPick={(x) => set({ metric: x })} />
      <Link note={v.cmp === 'off' ? 'なし' : cmpName} onClick={onCmp}>並べる</Link>
      <Link note={selCount(v.sel) ? '選んでいます' : 'なし'} onClick={onCond}>絞り込み</Link>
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
