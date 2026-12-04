// 画面下に短く出るお知らせ
import { create } from 'zustand';

const useToastStore = create<{ msg: string; n: number }>(() => ({ msg: '', n: 0 }));
let timer: ReturnType<typeof setTimeout> | undefined;

export function toast(msg: string) {
  useToastStore.setState((s) => ({ msg, n: s.n + 1 }));
  clearTimeout(timer);
  timer = setTimeout(() => useToastStore.setState({ msg: '' }), 2200);
}

export function Toast() {
  const { msg, n } = useToastStore();
  if (!msg) return null;
  return <div key={n} className="toast" role="status">{msg}</div>;
}
