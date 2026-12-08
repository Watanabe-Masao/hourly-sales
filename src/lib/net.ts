// マイナス（返品などで差し引きマイナス）の扱いを、画面ごとに変えないための決まり（レビュー R09）。
//
//  ・量（金額・数量）：差し引きのまま出す。棒グラフもマイナスはマイナスとして下に描く（棒の値の和＝表の合計）。0 に置きかえない
//  ・形（割合・累積・○%に届く時台・半分に届く時台・行の中の濃淡）：並びの中にマイナスが1つでもあれば「出さない」（算出対象外）。
//    マイナスを 0 に置きかえて割ると、分母は差し引きなのに分子は足し上げになり、100% を超えたり、届く時台がずれたりするため
//  ・どちらでも、マイナスがあることは画面に書き添える
//
// 構成比（推移の構成比の差・値引率）も同じ考え方で、すでに算出対象外にしている（trend.ts の shareOf・agg.ts の discRate）

/** 形（割合・累積）を出してよい並びか：マイナスが無く、合計がプラス */
export const shapeOk = (vals: readonly number[]): boolean => vals.every((x) => x >= 0) && vals.some((x) => x > 0);

/** 並びにマイナスがあるか */
export const hasNeg = (vals: readonly number[]): boolean => vals.some((x) => x < 0);

/**
 * 構成比（a ÷ b）。出せなければ null。
 * 分子と分母だけでは決められない（A 100円・B −50円 なら、合計 50円に対して A は 200%）。
 * partsOk に「分母を作る項目（同じ分け方の項目すべて）にマイナスが無いか」を必ず渡す。呼ぶ側が省けないよう、引数にしている
 */
export const shareOk = (a: number, b: number, partsOk: boolean): number | null => (partsOk && b > 0 && a >= 0 && a <= b ? a / b : null);

/** 単価（金額 ÷ 数量）。数量が 0 以下なら出さない */
export const unitPrice = (q: number, a: number): number | null => (q > 0 ? a / q : null);

/** 割合の文字（10% 未満は小数1桁）。出せなければ「—」 */
export const pctTxt = (r: number | null): string => (r == null ? '—' : `${(r * 100).toFixed(r < 0.1 ? 1 : 0)}%`);

export const NEG_NOTE = 'マイナス（返品などで差し引きマイナス）を含むため、割合・累積は出していません（算出対象外）。金額と数量は差し引きのまま出しています';
