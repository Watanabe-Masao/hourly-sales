// 比較結果の正本（比較エンジンの統合）。
//
// 並べる（表・グラフ・要約）は、どれもこの1つの形を読むだけにする。数値だけでなく、その数値を成り立たせている条件も一緒に持つ：
//   比べ方（指定した方式・実際の方式）・比べた店×日と日の対応（Sides）・元の集計値・分母・尺度・指標の値・差・増減率・要因・算出の状態・鮮度（どの条件の集計か）
// 画面は差や増減率を計算し直さない（値の正本は agg.ts の cmpVal、増減率は metrics.ts の diffRate、要因は decompose）。
import type { Dataset } from '../data/importer';
import { cmpVal, type Cell, type CmpVal } from './agg';
import { POP_LABEL, type Sides } from './compare';
import { decompose, scaled, type M } from './metrics';
import type { View } from '../state/store';

/**
 * 算出の状態（集計の前に、比べる組から決まる。net-zero・pending・error は集計の後）。
 *  ok：比べられる／net-zero：両方の側の差し引きの数量・金額・値引が 0（売れなかったのか、返品などで相殺されたのかは集計からは分からない。0 として出す）／
 *  pending：集計がまだ届いていない／error：集計に失敗した（どちらも 0 にしない。UI77-02）／
 *  no-data：今の側の暦に取り込んだ日が1日も無い（全日未取込）／no-base-data：相手の側が全日未取込／
 *  no-cur・no-base：取り込んだ日はあるが、その側に記録のある店×日が無い（記録なし）／
 *  no-common：両方の側に記録のある店が無い（共通店舗なし）／no-pair：共通の店はあるが、対応する日の両方に記録がある組が無い（対応日なし）
 */
export type CmpStatus = 'ok' | 'net-zero' | 'pending' | 'error' | 'no-data' | 'no-base-data' | 'no-cur' | 'no-base' | 'no-common' | 'no-pair';

/** 状態の説明（表・グラフで同じ文）。どれも「0 とは違うので差は出さない」（zero だけは 0 として出す） */
export function statusText(st: CmpStatus, curName: string, baseName: string): string {
  switch (st) {
    case 'ok': return '';
    // 差し引きが 0 なだけで「売れていない」とは言わない（返品・値引だけの記録で相殺された場合もある。UI77-03）
    case 'net-zero': return '両方の側とも、差し引きの数量・金額・値引は 0 です（売れなかったのか、返品などで差し引き 0 になったのかは、この集計からは分かりません）';
    case 'pending': return '並べる集計を待っています（まだ数字は出しません）';
    case 'error': return '並べる集計に失敗しました（0 とは違うので、数字は出しません）';
    case 'no-data': return `今の範囲（${curName}）の日は、1日も取り込まれていません（全日未取込）。差は出しません`;
    case 'no-base-data': return `並べる相手（${baseName}）の日は、1日も取り込まれていません（全日未取込）。差は出しません`;
    case 'no-cur': return `今の範囲（${curName}）に、記録のある店×日がありません（記録なし。0 とは違うので、差は出しません）`;
    case 'no-base': return `並べる相手（${baseName}）に、記録のある店×日がありません（記録なし。0 とは違うので、差は出しません）`;
    case 'no-common': return `両方の側に記録がある店がありません（${POP_LABEL.st}なし）。「${POP_LABEL.all}」なら比べられます`;
    case 'no-pair': return `同じ店で、対応する日の両方に記録がある組がありません（対応日なし）。「${POP_LABEL.st}」か「${POP_LABEL.all}」なら比べられます`;
  }
}

/** 集計の前に決まる状態（比べる組から）。店・項目を並べるときは、それぞれの側に組があるかだけ */
export function sidesStatus(s: Sides): CmpStatus {
  if (!s.curImp) return 'no-data';
  // 相手の側の未取込は、店を並べるとき（相手の店だけが未取込）も見る（UI77b-01）
  if (!s.baseImp) return 'no-base-data';
  const n = s.popCount;
  if (n && !n.curAll) return 'no-cur';
  if (n && !n.baseAll) return 'no-base';
  if (s.pop && s.pop !== 'all' && s.popStores && !s.popStores.common.length) return 'no-common';
  if (s.pop === 'pair' && !s.cur.length) return 'no-pair';
  if (!s.cur.length) return 'no-cur';
  if (!s.base.length) return 'no-base';
  return 'ok';
}

export type CmpResult = {
  /** 鮮度：どの条件（相手・比べ方・期間・店・項目・時間帯・指標・尺度）の結果か。画面は今の条件の key と同じときだけ数字を出す */ key: string;
  sides: Sides;
  /** 比べ方：指定した方式と実際の方式（日付の相手のとき） */ asked: Sides['popAsked']; pop: Sides['pop'];
  status: CmpStatus;
  /** 元の集計値（数量・金額・値引・外税値引。尺度をかける前）。null＝集計していない・届いていない・失敗・記録なし（0 にしない。UI77b-02） */ raw: { cur: Cell | null; base: Cell | null };
  /** 分母：記録のある日・店×日 */ den: { curDays: number; baseDays: number; curSD: number; baseSD: number };
  /** 上の数字の尺度：合計か1日平均か（長さの違う期間は、比べるための1日平均） */ scale: 'sum' | 'day'; forced: boolean;
  /** 尺度をかけた値（cur・base）。raw が null の側は null */ shown: { cur: Cell | null; base: Cell | null };
  /** 選んだ指標の 今・相手・差・増減率 */ val: CmpVal;
  /** 金額の 今・相手・差・増減率（要約に使う） */ amt: CmpVal;
  /** 金額の差の要因（数量の分・単価の分。足すと金額の差。尺度をかけた値で） */ decomp: { qty: M; price: M };
};

/** 表の比較の鮮度の key：比べ方・尺度・指標と、範囲の条件すべて（期間・店・階層・時間帯・絞り込み・除外。UI77-06・T77-08） */
export const tableCmpKey = (v: View) => cmpResultKey(v, JSON.stringify([v.period, v.from, v.to, v.store, v.path, v.flat, v.h1, v.h2, v.sel, v.ex]));
/** 鮮度の key：同じ key の集計だけを、同じ条件の結果として出す */
export const cmpResultKey = (v: Pick<View, 'cmp' | 'cpop' | 'per' | 'metric'>, extra: string) => [v.cmp, v.cpop ?? '', v.per, v.metric, extra].join('|');

/**
 * 比較結果を作る（表の並べる欄・グラフの並べる欄・要約が使う1つの作り方）。
 * cur・base：それぞれの側の合計（元の集計値。null＝まだ集計していない／記録なし）。per：利用者の選んだ尺度
 */
export function cmpResult(_ds: Dataset, sides: Sides, cur: Cell | null, base: Cell | null, metric: View['metric'], per: 'sum' | 'day', key: string, error?: string | null): CmpResult {
  const s0 = sidesStatus(sides);
  // 値の決まり（UI77-02・UI77b-02）：0 で埋めない。
  //  ・その側に組（記録のある店×日）が無い：集計しないので null（記録なし・未取込などは状態で書く）
  //  ・組はあるのに値が無い：集計待ち（pending）。失敗なら error。どちらも null のまま
  //  ・片方が未取込でも、もう片方の値が届いていなければ pending（届いていない値を 0 にしない）
  const needCur = sides.cur.length > 0, needBase = sides.base.length > 0;
  const missing = (needCur && cur == null) || (needBase && base == null);
  const st0: CmpStatus = error ? 'error' : missing ? 'pending' : s0;
  const rc: Cell | null = error || !needCur ? null : cur, rb: Cell | null = error || !needBase ? null : base;
  // 上の数字の尺度：選んだ尺度。ただし長さの違う期間（日数が違う）は、比べるための1日平均（そう書く。UI71-01）
  const scale: 'sum' | 'day' = sides.perDay || per === 'day' ? 'day' : 'sum';
  const sc = (c: Cell | null, days: number): Cell | null => { if (!c || scale === 'sum') return c; const f = (x: number) => scaled(x, days, 'day').shown.v ?? 0; return [f(c[0]), f(c[1]), f(c[2]), f(c[3])] as Cell; };
  const sCur = sc(rc, sides.curDays), sBase = sc(rb, sides.baseDays);
  const ok = st0 === 'ok';
  const status: CmpStatus = ok && rc && rb && !rc[0] && !rc[1] && !rc[2] && !rb[0] && !rb[1] && !rb[2] ? 'net-zero' : st0;
  const dc = ok && sCur && sBase ? decompose(sBase[0], sBase[1], sCur[0], sCur[1]) : null;
  return {
    key, sides, asked: sides.popAsked, pop: sides.pop, status,
    raw: { cur: rc, base: rb },
    den: { curDays: sides.curDays, baseDays: sides.baseDays, curSD: sides.cur.length, baseSD: sides.base.length },
    scale, forced: sides.perDay && per !== 'day',
    shown: { cur: sCur, base: sBase },
    // 値の正本 cmpVal：null の側は「記録なし」（差・率を出さない）
    val: cmpVal(sCur, sBase, metric), amt: cmpVal(sCur, sBase, 'a'),
    decomp: dc ? { qty: dc.qty, price: dc.price } : { qty: { v: null, why: 'empty' }, price: { v: null, why: 'empty' } },
  };
}
