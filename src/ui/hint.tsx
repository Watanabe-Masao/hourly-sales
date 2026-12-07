// 初回だけ、使う場所の近くで操作のヒント（一度出したものは端末に覚えておく）
import { useEffect, type ReactNode } from 'react';
import { create } from 'zustand';

const KEY = 'hourly-sales.hints';
const load = (): Record<string, 1> => { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; } };
const useHint = create<{ node: ReactNode | null; n: number }>(() => ({ node: null, n: 0 }));
let timer: ReturnType<typeof setTimeout> | undefined;

export const HINTS: Record<string, ReactNode> = {
  tb: <>名前を<b>タップ</b>で中へ、<b>長押し</b>でプレビュー、<b>右へスワイプ</b>で集計から外すチェック。数字の<b>タップ</b>でグラフ</>,
  cs: <>見出しの名前で上の階層へ、<b>▾</b>で同じ階層へ。内訳を<b>タップで強調</b>。棒は<b>横になぞる</b>とその範囲に絞れます</>,
  sh: <>マスを<b>タップ</b>でグラフ、<b>長押し</b>でプレビュー。<b>‹</b> か端末の「戻る」でひとつ前の画面に戻ります</>,
  so: <>行を<b>タップ</b>すると、下にその商品の「最後に売れた時刻」の日別推移が出ます</>,
  pk: <>カードを<b>左右にスワイプ</b>でページを切り替え。カードか下のメニューをタップでその画面へ</>,
};

/** k のヒントをまだ出していなければ出す */
export function useHintOnce(k: keyof typeof HINTS, when = true) {
  useEffect(() => {
    if (!when) return;
    const seen = load();
    if (seen[k]) return;
    const t = setTimeout(() => {
      // 実際に出したときに「出した」と記録する（出す前に閉じた画面ではまた出す）
      const s2 = load(); s2[k] = 1;
      try { localStorage.setItem(KEY, JSON.stringify(s2)); } catch { /* 保存できなくても出すだけ出す */ }
      useHint.setState((s) => ({ node: HINTS[k], n: s.n + 1 }));
      clearTimeout(timer);
      timer = setTimeout(() => useHint.setState({ node: null }), 7000);
    }, 600);
    return () => clearTimeout(t);
  }, [k, when]);
}

export function resetHints() { try { localStorage.removeItem(KEY); } catch { /* 無視 */ } }

export function Hint() {
  const { node, n } = useHint();
  if (!node) return null;
  return (
    <div key={n} className="hint1" role="status">
      <span>{node}</span>
      <button className="ib sm" aria-label="ヒントを閉じる" onClick={() => useHint.setState({ node: null })}>×</button>
    </div>
  );
}
