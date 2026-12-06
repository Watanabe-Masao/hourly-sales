// 画面下に短く出るお知らせ。undo を渡すと「元に戻す」ボタンがつく（決まり：表の条件を変えるショートカットは戻せるように）
import { create } from 'zustand';
import { useApp, type View } from '../state/store';

type St = { msg: string; n: number; undo: (() => void) | null };
const useToastStore = create<St>(() => ({ msg: '', n: 0, undo: null }));
let timer: ReturnType<typeof setTimeout> | undefined;

export function toast(msg: string, undo?: () => void) {
  useToastStore.setState((s) => ({ msg, n: s.n + 1, undo: undo ?? null }));
  clearTimeout(timer);
  timer = setTimeout(() => useToastStore.setState({ msg: '', undo: null }), undo ? 5000 : 2200);
}

/** 表の条件を変えて、「元に戻す」つきで知らせる */
/** 変えて、元に戻せるようにする。t を渡すと、その相手（開いている画面の範囲など）を元に戻す */
export function changeView(msg: string, change: () => void, t?: { v: View; set: (p: Partial<View>) => void }) {
  const before: View = t ? t.v : useApp.getState().v;
  change();
  toast(msg, () => { if (t) t.set(before); else useApp.getState().set(before); toast('元に戻しました'); });
}

export function Toast() {
  const { msg, n, undo } = useToastStore();
  if (!msg) return null;
  return (
    <div key={n} className="toast" role="status">
      <span>{msg}</span>
      {undo && <button onClick={() => { useToastStore.setState({ msg: '', undo: null }); undo(); }}>元に戻す</button>}
    </div>
  );
}
