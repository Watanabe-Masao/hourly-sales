// 取り込んだデータ（raw）に、まとめの決まり（lib/groups.ts）を当ててから、集計用の表と画面に出す。
// 画面と集計が使うのは当てたあとのデータ（ds）。端末に保存するのと、あとからデータを足すときに使うのは raw
import type { Dataset } from './importer';
import { loadIntoDuck } from './duck';
import { applyGroups, loadGroups, saveGroups, type Group } from '../lib/groups';
import { useApp } from '../state/store';

/** beforeSwap：集計用の表を入れ替える手前で行うこと（端末への保存など。失敗したら、前のまま） */
export async function showData(raw: Dataset, beforeSwap?: () => Promise<void>, groups: Group[] = loadGroups()) {
  const ds = applyGroups(raw, groups);
  await loadIntoDuck(ds, beforeSwap);
  useApp.getState().setDs(ds, raw);
}

/**
 * まとめの決まりを入れ替えて、集計と画面に反映する（取り込んだデータに当て直す）。
 * 反映できなかったら、決まりを前に戻す（保存した決まりと、画面の数字が食い違わないように）
 */
export async function changeGroups(next: Group[]) {
  const raw = useApp.getState().raw;
  if (!raw) return;
  const prev = loadGroups();
  saveGroups(next);
  try { await showData(raw, undefined, next); } catch (e) { saveGroups(prev); throw e; }
}
