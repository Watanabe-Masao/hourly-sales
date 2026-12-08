// 比べる顔ぶれ（取得実績・共通店舗・共通店舗・対応日）の切り替えと説明。表の並べる欄とグラフの並べる欄で同じもの。
// 「並べる」の基本の操作に付けて出す（奥の設定にしない）。どの店×日で比べているかを、いつも文で出す
import { useApp } from '../state/store';
import { POP_LABEL, POP_Q, popNote, type Sides } from '../lib/compare';

export function PopBar({ sides }: { sides: Sides }) {
  const ds = useApp((s) => s.ds)!;
  const set = useApp((s) => s.set);
  if (!sides.pop) return null;
  return (
    <div className="popb">
      <div className="seg" role="group" aria-label="比べる顔ぶれ">
        {sides.popAvail.map((k) => <button key={k} aria-pressed={sides.pop === k} title={POP_Q[k]} onClick={() => set({ cpop: k })}>{POP_LABEL[k]}</button>)}
      </div>
      <p className="gbn"><b>{POP_LABEL[sides.pop]}</b>：{POP_Q[sides.pop]}。{popNote(ds, sides)}</p>
    </div>
  );
}
