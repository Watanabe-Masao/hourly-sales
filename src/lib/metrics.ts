// 指標の正本：画面に出す計算値（単価・値引率・構成比・累積・最終販売・1日平均）の定義と計算を、ここ1か所に置く。
//
// 決まり
//  ・画面は、ここの関数が返した結果を表示するだけ。画面側で割り算・0 への置きかえ・成立条件の判定をしない
//    （守られているかは __tests__/guard.test.ts が調べる）
//  ・計算できないときは数字を出さない。理由（Why）を返し、画面はその言葉を出す
//  ・足し合わせられない指標（単価・率・構成比・最終販売・平均）は、足した結果から計算し直す。行の値を足したり最大を取ったりしない
//  ・定義は DEFS に書く。docs/metrics.md は DEFS から作り、テストで食い違いを見つける（定義と説明が離れないように）
//
// 数字の種類（レビューの 4 分類）：実績（金額・数量）／算出値（単価・値引率・構成比）／統計的要約（平均・中央値）／推定値（売り逃し）

/** 金額などのセル：[数量, 金額（税抜・差し引き）, 値引（税込・マイナス）, 値引（税抜・マイナス）] */
export type Cell4 = readonly [number, number, number, number] | (number[] & { length: 4 });

/** 範囲（第1〜第3四分位）を出す最小の件数 */
export const MIN_RANGE = 4;

/** 出せない理由 */
export type Why = 'empty' | 'zero-den' | 'negative' | 'neg-part' | 'over' | 'few';
export const WHY: Record<Why, string> = {
  'empty': '—',
  'zero-den': '算出不可',
  'negative': '算出対象外',
  'neg-part': '算出対象外',
  'over': '算出対象外',
  'few': '件数不足',
};
export const WHY_LONG: Record<Why, string> = {
  'empty': '値がありません',
  'zero-den': '分母が 0 です',
  'negative': '差し引きがマイナスで、この指標としては読めません',
  'neg-part': '分母を作る項目にマイナス（返品など）があり、割合として読めません',
  'over': '分子が分母を超えていて、割合として読めません',
  'few': `数が少なく、範囲を出せません（${MIN_RANGE} つ以上で出します）`,
};

/** 計算の結果：値か、出せない理由か */
export type M = { v: number; why?: undefined } | { v: null; why: Why };
export const ok = (v: number): M => ({ v });
export const no = (why: Why): M => ({ v: null, why });

// ---------------------------------------------------------------- 定義

export type Def = {
  id: string; name: string; kind: '実績' | '算出値' | '統計的要約' | '推定値'; unit: string;
  formula: string; sum: string; zero: string; minus: string; round: string;
};

export const DEFS: Def[] = [
  { id: 'amount', name: '金額', kind: '実績', unit: '円（表示は千円も）', formula: 'CSV の金額（税抜）の和。返品は差し引き', sum: '足せる', zero: '0', minus: '差し引きのまま出す。棒グラフは 0 の線から下に描く', round: '表示のときだけ' },
  { id: 'qty', name: '数量', kind: '実績', unit: '点', formula: 'CSV の数量の和。返品は差し引き', sum: '足せる（同じ数え方の商品どうし）', zero: '0', minus: '差し引きのまま出す', round: '整数' },
  { id: 'disc', name: '値引', kind: '実績', unit: '円（税込）', formula: 'CSV の値引（税込）の和。プラスにして出す', sum: '足せる', zero: '0', minus: '取り消しで差し引きマイナスなら、そのまま', round: '表示のときだけ' },
  { id: 'price', name: '単価', kind: '算出値', unit: '円／点', formula: '金額 ÷ 数量（足した金額を足した数量で割る。単価の平均ではない）', sum: '足せない（足した金額・数量から計算し直す）', zero: '数量 0 なら算出不可', minus: '数量 0 以下・金額マイナスなら算出対象外', round: '1円' },
  { id: 'discRate', name: '値引率', kind: '算出値', unit: '%', formula: '値引（税抜）÷（金額＋値引（税抜））。値引前の売価に対する割合', sum: '足せない（足した値から計算し直す）', zero: '金額も値引も 0 なら —', minus: '金額か値引がマイナスなら算出対象外', round: '小数1桁' },
  { id: 'share', name: '構成比', kind: '算出値', unit: '%', formula: '項目 ÷ 分母。分母＝同じ分け方（同じ階層）の項目の和', sum: '同じ分母どうしなら足せる', zero: '分母 0 なら算出不可', minus: '分母を作る項目に 1 つでもマイナスがあれば算出対象外（分子・分母がプラスでも）', round: '小数1桁。表示の合計が 100% にならなくても、中の値は書き換えない' },
  { id: 'reach', name: '○%に届く時台（累積）', kind: '算出値', unit: '時台', formula: '時台の順に足して、合計の ○% に初めて届いた時台（時台の終わりまでに届いた、という意味）', sum: '足せない', zero: '合計 0 なら —', minus: '並びに 1 つでもマイナスがあれば算出対象外', round: '時台（1時間）。時台の中を補って分を出すことはしない' },
  { id: 'last', name: '最終販売（売れた最後の時台）', kind: '算出値', unit: '時台', formula: '対象の中の、時台ごとの差し引き数量がプラスの、最後の時台。数量で決める（金額ではない）', sum: '足せない（合計行も、対象全体の時台ごとの数量から求める。行の最大は取らない）', zero: '売れた時台が無ければ —', minus: '返品だけの時台・売れた分と同じだけ返品がある時台は数えない', round: '時台' },
  { id: 'lastAgg', name: '最終販売のまとめ（複数の店・日）', kind: '統計的要約', unit: '時台', formula: '店×日ごとの最終販売を並べた中央値（店×日を同じ重さで数える。典型的な店の最終販売）。売れた時台のある店×日だけを数え、記録なし・未取込・売れなかった店×日は数えない', sum: '足せない（店×日の値を並べ直して求める）', zero: '売れた店×日が無ければ出さない', minus: '売れた時台の決まり（差し引き数量がプラス）に従う', round: '時台は整数。件数が偶数なら真ん中の2つのうち早いほう（下側。時台は間を取らない）' },
  { id: 'lastRange', name: '最終販売の範囲（真ん中の半分）', kind: '統計的要約', unit: '時台', formula: '店×日ごとの最終販売の、第1四分位〜第3四分位。分位点 p は、早い順に並べて ceil(p×件数) 番目（間を取らない）', sum: '足せない', zero: `店×日が ${MIN_RANGE} つ未満なら出さない（件数不足）`, minus: '最終販売と同じ', round: '時台は整数' },
  { id: 'lastTop', name: '遅い店の最終販売（日ごと）', kind: '統計的要約', unit: '時台', formula: '日ごとに、店のうち最も遅い最終販売 → その日の値の中央値（下側）。全店のどこかで販売が続いている時刻', sum: '足せない', zero: '売れた日が無ければ出さない', minus: '最終販売と同じ', round: '時台は整数。偶数なら下側' },
  { id: 'decomp', name: '金額の差の分け方（数量・単価）', kind: '算出値', unit: '円', formula: '数量の分＝(今の数量−前の数量)×(今の単価＋前の単価)÷2、単価の分＝(今の単価−前の単価)×(今の数量＋前の数量)÷2。2つを足すと金額の差にちょうどなる', sum: '足せない（部門などの単価の分には、商品の組み合わせの変化も入る）', zero: 'どちらかの期間の数量が 0 なら分けない', minus: 'どちらかの期間の数量か金額がマイナスなら分けない（算出対象外）', round: '表示で円に丸める' },
  { id: 'cmpDiff', name: '並べた差・増減率', kind: '算出値', unit: '円・点・%', formula: '差＝基準 − 相手。増減率＝差 ÷ 相手。前日・前週は、同じ店で両方の日に記録がある組だけで数える。長さの違う期間は、合計の差のほかに1日平均（記録のある日あたり）を並べる', sum: '足せない（足した値から計算し直す）', zero: '相手が 0 なら増減率は出さない（算出不可）。差は出す', minus: '相手がマイナスなら増減率は出さない（算出対象外）。差は出す', round: '率は小数1桁' },
  { id: 'dayAvg', name: '1日平均', kind: '統計的要約', unit: '円・点', formula: '合計 ÷ 店の明細がある日（記録のある日）の数。売れなかった日も分母に入れる', sum: '足せない', zero: '記録のある日が 0 なら —', minus: '差し引きのまま割る', round: '表示のときだけ' },
  { id: 'shareDiff', name: '構成比の差', kind: '算出値', unit: 'pt（ポイント）', formula: '今の週の構成比 − 前の週の構成比。両方の週に記録のある店×曜日だけで比べる', sum: '足せない', zero: '構成比を出せない週があれば —', minus: '構成比の決まりに従う', round: '小数1桁' },
  { id: 'lost', name: '売り逃しの数・金額（目安）', kind: '推定値', unit: '点・円', formula: '早く止まった日の、ふだんの売れ方から見た残りの数。単価はプラスの時台の金額 ÷ プラスの時台の数量', sum: '足すと目安の和（代わりの商品が売れた分は差し引いていない）', zero: '条件に満たなければ出さない', minus: 'プラスの時台だけで数える', round: '「約」を付ける' },
];

// ---------------------------------------------------------------- 合計・1日平均（集計の尺度）
//
// どの指標を 1日平均 にできるかは、ここだけで決める（画面で決めない）。
//  ・sum：足せる量（金額・数量・値引）。合計か、合計 ÷ 記録のある日（分母は coverage.ts の recDays。どの画面も同じ）
//  ・ratio：足した値から計算し直す（単価・値引率・構成比）。1日平均にしても値は変わらない（分子も分母も同じ日数で割るため）。日数で割らない
//  ・stat：統計的要約（最終販売）。合計・1日平均の対象外
//  ・est：推定値（売り逃し）。合計だけ
// 1日平均は、いつも「元の合計 ÷ 元の分母」から計算し直す。週や月の1日平均を平均しない（700÷7 と 600÷3 の平均 150 ではなく、1300÷10＝130）
export type Scale = 'sum' | 'ratio' | 'stat' | 'est';
export const SCALE: Record<string, { scale: Scale; per: string }> = {
  amount: { scale: 'sum', per: '合計 ÷ 記録のある日' }, qty: { scale: 'sum', per: '合計 ÷ 記録のある日' }, disc: { scale: 'sum', per: '合計 ÷ 記録のある日' },
  price: { scale: 'ratio', per: '集計後に計算し直す（日数で割らない）' }, discRate: { scale: 'ratio', per: '集計後に計算し直す（日数で割らない）' }, share: { scale: 'ratio', per: '集計後に計算し直す（日数で割らない）' },
  reach: { scale: 'ratio', per: '集計後に計算し直す' }, shareDiff: { scale: 'ratio', per: '集計後に計算し直す' },
  last: { scale: 'stat', per: '対象外' }, lastAgg: { scale: 'stat', per: '対象外（店×日の中央値）' }, lastRange: { scale: 'stat', per: '対象外' }, lastTop: { scale: 'stat', per: '対象外' },
  decomp: { scale: 'sum', per: '1日平均どうしの差を分ける（期間の長さが違うとき）' }, cmpDiff: { scale: 'sum', per: '1日平均どうしで差・増減率（期間の長さが違うとき）' },
  dayAvg: { scale: 'sum', per: 'それ自身が 合計 ÷ 記録のある日' }, lost: { scale: 'est', per: '合計だけ' },
};
/** 表の指標（View の metric）と定義の対応。尺度は SCALE だけから引く（分類を別に持たない） */
export const METRIC_DEF: Record<'a' | 'q' | 'd' | 'p' | 'l', string> = { a: 'amount', q: 'qty', d: 'disc', p: 'price', l: 'lastAgg' };
export const metricScale = (m: 'a' | 'q' | 'd' | 'p' | 'l'): Scale => SCALE[METRIC_DEF[m]].scale;

/**
 * 合計・1日平均の共通の計算（UI74：画面で割り算をしない）。元の合計と分母（記録のある日）を別々に持ち、表示する値を選ぶ。
 * 分母が 0 なら1日平均は算出不可（1日に置きかえない。UI74-04）
 */
export type Scaled = { total: number; days: number; avg: M; shown: M };
export function scaled(total: number, days: number, per: 'sum' | 'day'): Scaled {
  const avg = days > 0 ? ok(total / days) : no('zero-den');
  return { total, days, avg, shown: per === 'day' ? avg : ok(total) };
}
/** セル（数量・金額・値引）の表示：合計ならそのまま、1日平均なら分母で割る。分母が 0 で1日平均なら null（算出不可） */
export const shownCell = <T extends number[]>(c: T, days: number, per: 'sum' | 'day'): T | null => (per === 'day' ? perDayCell(c, days) : c);
/**
 * 1日平均：合計 ÷ 記録のある日。足せる量だけ（ratio・stat に使わない）。記録のある日が 0 なら「—」
 * セル（数量・金額・値引）を丸ごと割るので、同じセルから計算し直す単価・値引率は変わらない
 */
export function perDayCell<T extends number[]>(c: T, recDays: number): T | null {
  if (recDays <= 0) return null;
  const out = c.slice() as T;
  for (let i = 0; i < out.length; i++) out[i] = out[i] / recDays;
  return out;
}

// ---------------------------------------------------------------- 計算

/** 単価（金額 ÷ 数量） */
export function price(q: number, a: number): M {
  if (q === 0 && a === 0) return no('empty');
  if (q === 0) return no('zero-den');
  if (q < 0 || a < 0) return no('negative');
  return ok(a / q);
}

/** 値引率（値引（税抜）÷（金額＋値引（税抜））） */
export function discRate(c: Cell4): M {
  const d = -c[3], base = c[1] + d;
  if (c[1] === 0 && d === 0) return no('empty');
  if (c[1] < 0 || d < 0) return no('negative');
  if (base <= 0) return no('zero-den');
  return ok(d / base);
}

/**
 * 構成比：a ÷ 分母。分母を作る項目すべて（parts）を渡す。parts の中に 1 つでもマイナスがあれば出さない。
 * 項目の値が手元に無く、SQL などで「マイナスの項目があるか」だけ分かるときは shareBy を使う
 */
export function share(a: number, parts: readonly number[]): M {
  return shareBy(a, parts.reduce((s, x) => s + x, 0), !parts.some((x) => x < 0));
}
/** 構成比：分母の合計と「分母を作る項目にマイナスが無いか」から。呼ぶ側が省けないよう、判定は引数で必ず受け取る */
export function shareBy(a: number, total: number, partsOk: boolean): M {
  if (!partsOk) return no('neg-part');
  if (total === 0) return a === 0 ? no('empty') : no('zero-den');
  if (total < 0 || a < 0) return no('negative');
  if (a > total) return no('over');
  return ok(a / total);
}

/** 形（割合・累積）を出してよい並びか：マイナスが無く、合計がプラス */
export const shapeOk = (vals: readonly number[]): boolean => vals.every((x) => x >= 0) && vals.some((x) => x > 0);

/** 累積が t（0〜1）に届いた位置。出せなければ null（マイナスを含む・合計 0） */
export function reachAt(vals: readonly number[], t: number): number | null {
  if (!shapeOk(vals)) return null;
  const T = vals.reduce((a, b) => a + b, 0);
  let s = 0;
  for (let k = 0; k < vals.length; k++) { s += vals[k]; if (s / T >= t) return k; }
  return vals.length - 1;
}

/** 累積の割合（end までの和 ÷ 全体） */
export function cumShare(vals: readonly number[], end: number): M {
  if (!shapeOk(vals)) return vals.some((x) => x < 0) ? no('neg-part') : no('empty');
  let a = 0;
  for (let i = 0; i <= end && i < vals.length; i++) a += vals[i];
  return ok(a / vals.reduce((s, x) => s + x, 0));
}

/** 最終販売：差し引き数量がプラスの、最後の位置。無ければ -1。数量の並びを渡す（金額ではない） */
export function lastPos(qty: readonly number[]): number {
  let last = -1;
  qty.forEach((x, k) => { if (x > 0) last = k; });
  return last;
}

/** 増減率：(基準 − 相手) ÷ 相手。相手が 0 以下なら出さない */
export function diffRate(cur: number, base: number): M {
  if (cur === 0 && base === 0) return no('empty');
  if (base === 0) return no('zero-den');
  if (base < 0 || cur < 0) return no('negative');
  return ok((cur - base) / base);
}

/** 1日平均：合計 ÷ 記録のある日の数 */
export function dayAvg(total: number, recDays: number): M {
  return recDays > 0 ? ok(total / recDays) : no('empty');
}

/**
 * 時台などの「間を取らない」分位点：早い順に並べて ceil(p×件数) 番目。p＝0.5 で件数が偶数なら下側の中央値。
 * 一般の数量の中央値（間を取る）とは別の定義（時台は 15.5 時台のような値を持たないため）
 */
export function quantileLow(sorted: readonly number[], p: number): number | null {
  const n = sorted.length;
  if (!n) return null;
  return sorted[Math.min(n - 1, Math.max(0, Math.ceil(p * n) - 1))];
}
/** 店×日などの時台の並びの要約：中央値・第1〜第3四分位（MIN_RANGE 件未満は範囲を出さない） */
export function hourDist(hs: readonly number[]): { n: number; med: M; q1: M; q3: M } {
  const xs = [...hs].sort((a, b) => a - b), n = xs.length;
  if (!n) return { n, med: no('empty'), q1: no('empty'), q3: no('empty') };
  const r = (p: number): M => (n < MIN_RANGE ? no('few') : ok(quantileLow(xs, p)!));
  return { n, med: ok(quantileLow(xs, 0.5)!), q1: r(0.25), q3: r(0.75) };
}

/**
 * 金額の差を、数量の分と単価の分に分ける（両方の平均で重みをつける、対称な分け方）。qty.v + price.v ＝ 差（ちょうど）
 * どちらかの期間の数量が 0 以下・金額がマイナスなら分けない
 */
export function decompose(q0: number, a0: number, q1: number, a1: number): { diff: number; qty: M; price: M } {
  const diff = a1 - a0;
  if (q0 < 0 || q1 < 0 || a0 < 0 || a1 < 0) return { diff, qty: no('negative'), price: no('negative') };
  if (q0 === 0 || q1 === 0) return { diff, qty: no('zero-den'), price: no('zero-den') };
  const p0 = a0 / q0, p1 = a1 / q1;
  return { diff, qty: ok((q1 - q0) * (p1 + p0) / 2), price: ok((p1 - p0) * (q1 + q0) / 2) };
}

// ---------------------------------------------------------------- 表示

/** 割合の文字（10% 未満は小数1桁）。出せなければ理由の短い言葉 */
export function pct(m: M, opt: { digits?: number; short?: boolean } = {}): string {
  if (m.v == null) return opt.short ? (m.why === 'empty' ? '—' : '対象外') : WHY[m.why];
  const r = m.v, d = opt.digits ?? (r < 0.1 ? 1 : 0);
  return `${(r * 100).toFixed(d)}%`;
}
/** 割合の文字（細かめ：1% 未満は小数2桁、それ以外は小数1桁） */
export const pctFine = (m: M): string => (m.v == null ? WHY[m.why] : `${(m.v * 100).toFixed(m.v < 0.01 ? 2 : 1)}%`);
/** 構成比の差などの「ポイント」の数（符号なし・小数1桁）。0.05 → "5.0" */
export const ptTxt = (x: number): string => (Math.abs(x) * 100).toFixed(1);
/** 出せなければ「—」にする（狭い所用） */
export const dash = (m: M, f: (v: number) => string): string => (m.v == null ? '—' : f(m.v));

// ---------------------------------------------------------------- 定義書（docs/metrics.md）

/** DEFS から定義書を作る。docs/metrics.md はこの出力と同じでなければならない（テストで確かめる） */
export function renderDefs(): string {
  const esc = (x: string) => x.replace(/\|/g, '／');
  const head = [
    '# 指標の定義',
    '',
    '> このファイルは `src/lib/metrics.ts` の `DEFS` から作っています。手で書き換えず、`DEFS` を直してから `npm run defs` で作り直してください（テストで食い違いを見つけます）。',
    '',
    '計算できないときは数字を出さず、理由を出します：' + (Object.keys(WHY) as Why[]).map((k) => `${WHY[k] === '—' ? '「—」' : `「${WHY[k]}」`}＝${WHY_LONG[k]}`).join('／') + '。',
    '',
    '| 指標 | 種類 | 単位 | 式 | 足し合わせ | 1日平均 | 0 のとき | マイナスのとき | 丸め |',
    '|---|---|---|---|---|---|---|---|---|',
  ];
  return [...head, ...DEFS.map((d) => `| ${esc(d.name)}（\`${d.id}\`） | ${d.kind} | ${esc(d.unit)} | ${esc(d.formula)} | ${esc(d.sum)} | ${esc(SCALE[d.id]?.per ?? '')} | ${esc(d.zero)} | ${esc(d.minus)} | ${esc(d.round)} |`), ''].join('\n');
}
