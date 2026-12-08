// 比べる顔ぶれ（取得実績・共通店舗・共通店舗・対応日）の切り替えと説明。表の並べる欄とグラフの並べる欄で同じもの。
// 「並べる」の基本の操作に付けて出す（奥の設定にしない）。どの店×日で比べているかを、いつも文で出す。
// 比べる組が無くても（集計の前でも）出す。比べ方を変えて抜け出せるように（UI76-01）
import { useApp } from '../state/store';
import { POP_LABEL, POP_Q, popNote, type Pop, type Sides } from '../lib/compare';
import { changeView } from './toast';

const ALL: Pop[] = ['all', 'st', 'pair'];

export function PopBar({ sides }: { sides: Sides }) {
  const ds = useApp((s) => s.ds)!;
  const set = useApp((s) => s.set);
  if (!sides.pop) return null;
  // 変えるときも「元に戻す」をつける（商品・店・期間・時間帯は変えない。UI76-08）
  const pick = (k: Pop) => changeView(`${POP_LABEL[k]}で比べます`, () => set({ cpop: k }));
  const asked = sides.popAsked ?? sides.pop;
  return (
    <div className="popb">
      <div className="seg" role="group" aria-label="比べる顔ぶれ">
        {ALL.map((k) => {
          const ok = sides.popAvail.includes(k);
          return <button key={k} aria-pressed={sides.pop === k} disabled={!ok} title={ok ? POP_Q[k] : '長さの違う期間は、日を1日ずつ対応させられません'} onClick={() => pick(k)}>{POP_LABEL[k]}</button>;
        })}
      </div>
      {/* 選んだ方式が使えないときは、選んだ方式と実際の方式を両方書く（UI76-05） */}
      {asked !== sides.pop && <p className="gbn neg">選んだ比べ方：{POP_LABEL[asked]} → 実際は <b>{POP_LABEL[sides.pop]}</b> で比べています</p>}
      <p className="gbn"><b>{POP_LABEL[sides.pop]}</b>：{POP_Q[sides.pop]}。{popNote(ds, sides)}</p>
    </div>
  );
}
