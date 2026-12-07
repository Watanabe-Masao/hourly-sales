// 「戻る」を1つにそろえる仕組み（B）：開いているもの（引き出し・画面・階層）の数だけブラウザの履歴に段を積み、
// 端末の「戻る」（Android の戻る・ブラウザの戻る・iOS の端からのスワイプ）で、いちばん手前のものを1つ戻す。
//  ・履歴の段は中身を持たない（深さだけ）。「開いているものの合計」と「履歴の深さ」を、あとから合わせる
//    （同じ瞬間の開閉はまとめて1回で合わせる。閉じてすぐ別のものを開いても、履歴は動かない）
//  ・どれを戻すかは強さ（prio）で決める：手前に出ているものほど大きい
//  ・画面のボタン（×・‹）で閉じたときは、合計が減るので履歴のほうを戻して合わせる

export type HistoryLike = { readonly state: unknown; pushState(state: unknown, unused: string): void; go(delta: number): void };
export type Owner = { prio: number; count: number; fn: () => void };

const depthOf = (s: unknown) => (s && typeof s === 'object' && typeof (s as { hsb?: unknown }).hsb === 'number' ? (s as { hsb: number }).hsb : 0);

export function createBack(h: HistoryLike, later: (f: () => void) => void = queueMicrotask) {
  const owners = new Set<Owner>();
  let hist = depthOf(h.state); // 履歴のいまの深さ（開き直したときは、前に積んだ段が残っている）
  let waiting = false; // 自分で履歴を戻している途中（その知らせが来るまで待つ）
  let scheduled = false;
  const want = () => { let n = 0; owners.forEach((o) => { n += o.count; }); return n; };

  function sync() {
    if (scheduled) return;
    scheduled = true;
    later(() => {
      scheduled = false;
      if (waiting) return;
      const w = want();
      if (w > hist) { for (let d = hist + 1; d <= w; d++) h.pushState({ hsb: d }, ''); hist = w; }
      else if (w < hist) { waiting = true; h.go(w - hist); }
    });
  }

  /** 履歴が動いたとき（popstate）に、そのときの state を渡す */
  function onPop(state: unknown) {
    hist = depthOf(state);
    if (waiting) { waiting = false; sync(); return; }
    // 利用者の「戻る」：深さが合うまで、手前のものから1つずつ戻す
    for (let guard = 0; want() > hist && guard < 50; guard++) {
      let top: Owner | null = null;
      owners.forEach((o) => { if (o.count > 0 && (!top || o.prio > top.prio)) top = o; });
      if (!top) break;
      const t: Owner = top;
      t.count--;
      t.fn();
    }
    sync(); // 「進む」で、もう無い段に来たときは、合う深さまで戻す
  }

  if (hist > 0) sync();
  return {
    add(prio: number, fn: () => void): Owner { const o = { prio, count: 0, fn }; owners.add(o); return o; },
    set(o: Owner, count: number) { if (o.count === count) return; o.count = count; sync(); },
    remove(o: Owner) { owners.delete(o); if (o.count) sync(); },
    onPop,
    /** 確かめる用 */ depth: () => hist,
  };
}

// 強さ：手前に出ているものほど大きい（同時に開いているとき、大きいものから戻す）
export const BACK = {
  tab: 5, // B：下の切り替えで開いた見方（グラフ・日×時間帯・売り切れ）。階層を上がりきってから、表へ戻る
  table: 10, // 表の階層（1段ごとに1つ。戻ると上の階層へ）
  page: 30, // グラフと内訳・日×時間帯・売り切れ・推移（1画面ごとに1つ。戻るとひとつ前の画面へ）
  inPage: 31, // グラフと内訳の中での項目の移動
  check: 50, // 集計から外す行を選んでいる間
  steps: 60, // 指定の引き出し
  sheet: 72, cond: 73, cal: 74, scope: 78, search: 80, // 引き出しから開く選択
  peek: 85, // 長押しのプレビュー
  menu: 90,
  importer: 95, // 「別のデータを読み込む」の画面
} as const;
