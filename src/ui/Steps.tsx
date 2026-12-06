// 指定の順番：①店舗 → ②日付 → ③時間帯 → ④列 → ⑤条件（部門〜商品・行） → ⑥表示。
// 下の帯（今の指定のまとめ）からこの一覧を開き、上から順に1つずつ指定する。各段を押すとその選択の画面へ行き、決めるとこの一覧に戻る
import { useApp, rowLevel, LV } from '../state/store';
import { periodLabel, hourLabel } from '../lib/period';
import { metricLabel } from '../lib/fmt';
import { selCount } from '../lib/cond';
import { CMP_LABEL } from '../lib/compare';
import { Shell } from './Shell';

export type StepKey = 'store' | 'date' | 'hour' | 'axis' | 'cond' | 'show';

/** 段ごとの名前と今の値 */
export function useSteps(): { k: StepKey; n: string; val: string }[] {
  const ds = useApp((s) => s.ds)!;
  const v = useApp((s) => s.v);
  const path = v.path.length ? v.path.map((id, l) => ds.levels[l][id][0]).join(' › ') : '全部門';
  return [
    { k: 'store', n: '店舗', val: v.store < 0 ? '全店' : ds.stores[v.store] + '店' },
    { k: 'date', n: '日付', val: periodLabel(ds, v.period, v.from, v.to) },
    { k: 'hour', n: '時間帯', val: hourLabel(v.h1, v.h2) },
    { k: 'axis', n: '列', val: { date: '日別', hour: '時間帯', store: '店舗' }[v.axis] },
    { k: 'cond', n: '条件', val: `${path}${selCount(v.sel) ? '・絞り込み' : ''}・行：${LV[rowLevel(v)]}` },
    { k: 'show', n: '表示', val: `${metricLabel[v.metric]}${v.cmp !== 'off' && v.metric !== 'l' ? `・${CMP_LABEL[v.cmp]}と比べる` : ''}` },
  ];
}

export function Steps({ onOpen, onClose }: { onOpen: (k: StepKey) => void; onClose: () => void }) {
  const steps = useSteps();
  return (
    <Shell titleId="stp" title={<h2 id="stp">指定</h2>} sub="上から順に指定する。押すとその選択へ、決めるとここに戻る" onClose={onClose}
      foot={<div className="csf"><span /><button className="ok" onClick={onClose}>この指定で見る</button></div>}>
      <ol className="stpl">
        {steps.map((s, i) => (
          <li key={s.k}>
            <button onClick={() => onOpen(s.k)} aria-label={`${i + 1}、${s.n}（いま：${s.val}）を指定する`}>
              <span className="stpn" aria-hidden="true">{i + 1}</span>
              <span className="stpk">{s.n}</span>
              <b>{s.val}</b>
              <i aria-hidden="true">›</i>
            </button>
          </li>
        ))}
      </ol>
    </Shell>
  );
}

/** 下の帯：今の指定を順番どおりにまとめて見せ、押すと指定の一覧を開く */
export function StepBar({ onOpen }: { onOpen: () => void }) {
  const steps = useSteps();
  return (
    <nav className="bnav stpb" aria-label="指定">
      <button onClick={onOpen} aria-label={`指定を変える（${steps.map((s) => `${s.n}：${s.val}`).join('、')}）`}>
        <span className="stpv">{steps.map((s, i) => <span key={s.k}><em>{i + 1}</em>{s.val}</span>)}</span>
        <b>指定</b>
      </button>
    </nav>
  );
}
