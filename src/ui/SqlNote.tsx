// 問い合わせの読み込み中・失敗の共通の表示（useSql の結果をそのまま渡す）
import type { SqlState } from '../data/useSql';

export function SqlNote({ q, what = '集計' }: { q: SqlState<unknown>; what?: string }) {
  if (q.error) return <p className="err" role="alert">{what}できませんでした：{q.error}</p>;
  if (q.loading && !q.data) return <p className="mut" aria-live="polite">{what}中…</p>;
  return null;
}
