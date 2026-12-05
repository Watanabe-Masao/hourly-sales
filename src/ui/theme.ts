// 画面の明暗：自動（端末の設定に合わせる）／暗い／明るい。端末ごとに覚えておく
import { create } from 'zustand';

export type Theme = 'auto' | 'dark' | 'light';
const KEY = 'hourly-sales.theme';
const read = (): Theme => { try { const t = localStorage.getItem(KEY); return t === 'dark' || t === 'light' ? t : 'auto'; } catch { return 'auto'; } };
const mq = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: light)') : null;

function apply(t: Theme) {
  const light = t === 'light' || (t === 'auto' && !!mq?.matches);
  document.documentElement.dataset.theme = light ? 'light' : 'dark';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', light ? '#f4f6fb' : '#0b0f19');
}

export const useTheme = create<{ t: Theme; set: (t: Theme) => void }>((set) => ({
  t: read(),
  set: (t) => { try { localStorage.setItem(KEY, t); } catch { /* 保存できなくても今は変える */ } apply(t); set({ t }); },
}));

/** 起動時に一度。自動のときは端末の設定が変わったら追いかける */
export function initTheme() {
  apply(useTheme.getState().t);
  mq?.addEventListener?.('change', () => { if (useTheme.getState().t === 'auto') apply('auto'); });
}
