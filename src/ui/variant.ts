// 配置の A/B：A＝今までどおり、B＝試し中の新しい配置。同じ本番の中で切り替えて、実機で触り比べる。端末ごとに覚えておく
// いまの B：上の帯を小さくして（アプリ名と数字の段をなくす）、下で 表・グラフ・日×時間帯・売り切れ を切り替える
// 決まり：B で良いと決まったものは標準にして、A 側のコードを消す（二本立てを長く残さない）
import { create } from 'zustand';

export type Variant = 'a' | 'b';
const KEY = 'hourly-sales.ui';
const read = (): Variant => { try { return localStorage.getItem(KEY) === 'b' ? 'b' : 'a'; } catch { return 'a'; } };

export const useVariant = create<{ ab: Variant; set: (ab: Variant) => void }>((set) => ({
  ab: read(),
  set: (ab) => { try { localStorage.setItem(KEY, ab); } catch { /* 保存できなくても今は変える */ } set({ ab }); },
}));
