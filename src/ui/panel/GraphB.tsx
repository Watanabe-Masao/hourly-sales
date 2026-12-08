// グラフの部品。
// 決まり
//  ・1つのグラフは1つの問いに答える（見出しを問いの形に）。目盛りは1つだけ（累積の線と右の目盛りは置かない）
//  ・棒は一色。色を変えるのは「選んでいる範囲の外」と「内訳で1つ選んだ分」だけ（薄い／ふつうの2段）
//  ・数字はタップで読む。横になぞると、その範囲に絞る（日付の選び方と同じ。縦に動かし始めたらスクロール）
//  ・文字はデータの色を着ない（名前・数字は文字の色。色は棒とマスだけ）
import { useId, useRef, useState, type ReactNode } from 'react';
import { buzz } from '../useSwipe';
import type { Move } from '../../lib/trend';
import { hasNeg } from '../../lib/net';
import { dash, lastPos, pct as pctM, reachAt, shareBy } from '../../lib/metrics';

/**
 * 帯に付ける印：30%・50%・80%に届く時台（at：位置 → 届いた割合。同じ時台に2つ届くこともある）と、最後に売れた時台（last。無ければ -1）。
 *  ・30・50・80% は、選んでいる数字（vals：金額か数量）で数える。マイナスを含む並びでは出さない（at は空。lib/net.ts）
 *  ・最後に売れた時台は、いつも数量（qty）で決める：その時台の差し引き数量がプラスの、最後の時台（lib/lastsale.ts と同じ決まり）。
 *    金額と数量を切り替えても × は動かない（PR #66 レビュー R66-03）
 */
export function marksOf(vals: number[], qty: number[]): { at: Map<number, number[]>; last: number } {
  const at = new Map<number, number[]>();
  for (const p of [30, 50, 80]) { const k = reachAt(vals, p / 100); if (k != null) at.set(k, [...(at.get(k) ?? []), p]); }
  return { at, last: lastPos(qty) };
}

/** 目盛りの上の端：1・2・2.5・5 × 10 のべきに切り上げる */
export function niceMax(x: number): number {
  if (!(x > 0)) return 1;
  const p = 10 ** Math.floor(Math.log10(x));
  for (const m of [1, 2, 2.5, 5, 10]) if (x <= m * p) return m * p;
  return 10 * p;
}

/**
 * 一色の棒グラフ（時間ごと・日ごと）。
 *  on(i)：選んでいる範囲の中か（外は薄く）／over：内訳で選んだ分（その分だけふつうの色、全体は薄く）
 */
/**
 * 符号つきの棒の位置（どの棒グラフもこれで描く。マイナスは 0 の線から下へ。R09・UI71b-01）。
 * top・bot は目盛りの上端・下端（bot は 0 以下）。返すのは CSS の height・bottom（%）
 */
export const signedAt = (x: number, top: number, bot: number): { height: string; bottom: string } => {
  const span = top - bot || 1, z = (-bot / span) * 100, h = (Math.abs(x) / span) * 100;
  return { height: `${h}%`, bottom: `${x < 0 ? z - h : z}%` };
};
/** 並びから目盛りの上端・下端（0 を必ず含む） */
export const signedRange = (vals: number[]): { top: number; bot: number } => ({ top: Math.max(0, ...vals), bot: Math.min(0, ...vals) });

export function Bars({ n, value, zeroMark, over, on, tick, mark, yfmt, unit, cap, peek, onPeek, onNarrow, onRange, label }: {
  n: number; /** 棒の値。null＝算出できない（点線の枠）、undefined＝値なし（何も描かない）。0 とは別にする（UI-12・UI69-06） */ value: (i: number) => number | null | undefined;
  /** 0 を細い線で描く（率のグラフで、0% と「値なし」を見分けるため） */ zeroMark?: boolean; over?: (i: number) => number; on: (i: number) => boolean;
  /** 横の目盛りの文字（空なら出さない） */ tick: (i: number) => string;
  /** 棒の下の印（土＝'sa'、日＝'su'） */ mark?: (i: number) => '' | 'sa' | 'su';
  /** 縦の目盛りの数字と単位 */ yfmt: (x: number) => string; unit: string;
  /** いちばん大きい棒の上に出す数字 */ cap: (x: number) => string;
  /** タップして読んでいる棒 */ peek: number | null; onPeek: (i: number | null) => void;
  onNarrow: (lo: number, hi: number) => void;
  /** なぞっている途中の範囲（離したら null）。なぞりながら、その範囲の合計を読めるように */ onRange?: (r: [number, number] | null) => void;
  label: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [pv, setPv] = useState<[number, number] | null>(null); // なぞっている途中の範囲
  const g = useRef<{ i0: number; x: number; y: number; on: boolean; id: number } | null>(null);
  // 値は差し引きのまま。マイナスは 0 の線から下に描く（0 に置きかえると、棒の値の和が表の合計と合わなくなる）
  const raw = Array.from({ length: n }, (_, i) => value(i));
  const naN = raw.filter((x) => x === null).length;
  const vals = raw.map((x) => x ?? 0);
  const oxN = over ? vals.filter((x, i) => { const ov = over(i); return ov !== 0 && !(x > 0 && ov >= 0 && ov <= x); }).length : 0;
  const top = niceMax(Math.max(0, ...vals)), lo = Math.min(0, ...vals), bot = lo < 0 ? -niceMax(-lo) : 0;
  const span = top - bot, z = (-bot / span) * 100; // 0 の線の高さ（%）
  let pk = -1;
  vals.forEach((x, i) => { if (x > 0 && (pk < 0 || x > vals[pk])) pk = i; });
  const at = (x: number) => { const r = box.current!.getBoundingClientRect(); return Math.max(0, Math.min(n - 1, Math.floor(((x - r.left) / r.width) * n))); };
  const down = (e: React.PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    g.current = { i0: at(e.clientX), x: e.clientX, y: e.clientY, on: false, id: e.pointerId };
  };
  const move = (e: React.PointerEvent) => {
    const s = g.current;
    if (!s) return;
    if (!s.on) {
      const dx = Math.abs(e.clientX - s.x), dy = Math.abs(e.clientY - s.y);
      if (dy > 10 && dy > dx) { g.current = null; return; } // 縦に動かし始めたらスクロール
      if (dx < 8) return;
      s.on = true;
      try { box.current?.setPointerCapture(s.id); } catch { /* 取れなくても続ける */ }
      buzz();
    }
    const i = at(e.clientX), lo = Math.min(s.i0, i), hi = Math.max(s.i0, i);
    if (!pv || pv[0] !== lo || pv[1] !== hi) { setPv([lo, hi]); onRange?.([lo, hi]); }
  };
  const end = (commit: boolean) => {
    const s = g.current;
    g.current = null;
    if (s?.on) onRange?.(null);
    if (commit && s) { if (s.on && pv) onNarrow(pv[0], pv[1]); else if (!s.on) onPeek(peek === s.i0 ? null : s.i0); }
    setPv(null);
  };
  const key = (e: React.KeyboardEvent) => {
    const d = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
    if (d) { e.preventDefault(); onPeek(Math.max(0, Math.min(n - 1, (peek ?? (d > 0 ? -1 : n)) + d))); }
    else if (e.key === 'Enter' && peek != null) onNarrow(peek, peek);
    else if (e.key === 'Escape' && peek != null) { e.stopPropagation(); onPeek(null); }
  };
  const lit = (i: number) => (pv ? i >= pv[0] && i <= pv[1] : on(i));
  return (
    <div className={'gbc' + (n > 31 ? ' dense' : '')}>
      <div className="gbp">
        <span className="gbu">{unit}</span>
        {(bot < 0 ? [top, 0, bot] : [top, top / 2, 0]).map((y) => <span key={y} className={'gbl' + (y === 0 && bot < 0 ? ' z' : '')} style={{ bottom: `${((y - bot) / span) * 100}%` }}><em>{yfmt(y)}</em></span>)}
        <div className="gbb" ref={box} role="slider" tabIndex={0} aria-label={label} aria-valuemin={0} aria-valuemax={n - 1} aria-valuenow={peek ?? 0}
          aria-valuetext={peek != null ? `${tick(peek) || peek + 1} ${raw[peek] === null ? '算出対象外' : raw[peek] === undefined ? '値なし' : cap(vals[peek])}` : '未選択（左右の矢印で読む、Enter でその範囲に絞る）'}
          onPointerDown={down} onPointerMove={move} onPointerUp={() => end(true)} onPointerCancel={() => end(false)} onKeyDown={key}>
          {vals.map((x, i) => {
            // 重ねる：内訳がその棒の中に収まるときだけ（棒がプラスで、内訳が 0〜棒の値）。
            // 内訳にマイナスがある・内訳が棒より大きい（ほかの内訳のマイナスで棒が小さくなった）時台は重ねず、印を付ける（R66-04）
            const ov = over ? over(i) : null;
            const o = ov != null && x > 0 && ov >= 0 && ov <= x ? ov : null;
            const ox = ov != null && ov !== 0 && o == null;
            const pos = signedAt(x, top, bot);
            if (raw[i] === null) return <span key={i} className={'b na' + (peek === i ? ' pk' : '')} style={{ bottom: `${z}%` }} />;
            if (raw[i] === undefined) return <span key={i} className={'b emp' + (peek === i ? ' pk' : '')} style={{ height: 0, bottom: `${z}%` }} />;
            return (
              <span key={i} className={'b' + (zeroMark && x === 0 ? ' zr' : '') + (x < 0 ? ' neg' : '') + (lit(i) && o == null && !ox ? '' : ' soft') + (ox ? ' ox' : '') + (peek === i ? ' pk' : '')} style={pos}>
                {o != null && x > 0 && <i className={lit(i) ? '' : 'soft'} style={{ height: `${(o / x) * 100}%` }} />}
                {i === pk && o == null && <b className={i < 2 ? 'l' : i > n - 3 ? 'r' : ''}>{cap(x)}</b>}
              </span>
            );
          })}
        </div>
      </div>
      <div className="gbx" aria-hidden="true">{vals.map((_, i) => <span key={i} className={mark?.(i) || ''}><em>{tick(i)}</em></span>)}</div>
      {zeroMark && <p className="gbn">細い線＝0%（売上はあり、値引なし）。何も無い所＝売上も値引も無く、率を出せません</p>}
      {naN > 0 && <p className="gbn neg">点線の枠（{naN}本）は算出対象外（返品などで差し引きがマイナス、または分母が 0）。0 とは違います</p>}
      {oxN > 0 && <p className="gbn neg">斜線の棒（{oxN}本）は、内訳か全体にマイナス（返品など）があるため、選んだ項目を重ねていません</p>}
    </div>
  );
}

/** 内訳：名前つきの横棒（多い順）。押すと中へ */
export function RankBars({ rows, total, amount, onPick, max = 40 }: {
  rows: { id: number; name: string; v: number }[]; total: number; amount: (x: number) => string; onPick: (id: number, name: string) => void; max?: number;
}) {
  const top = Math.max(1e-9, ...rows.map((r) => Math.abs(r.v))), rest = rows.slice(max);
  // 割合：中にマイナスの行があれば、どの行も出さない（分母の合計が差し引きなので、100% を超える。lib/net.ts）
  const neg = hasNeg(rows.map((r) => r.v));
  const pct = (x: number) => dash(shareBy(x, total, !neg), () => pctM(shareBy(x, total, !neg)));
  return (
    <ul className="gbr">
      {rows.slice(0, max).map((r) => (
        <li key={r.id}>
          <button onClick={() => onPick(r.id, r.name)} aria-label={`${r.name} ${pct(r.v)} ${amount(r.v)}。押すと中へ`}>
            <span className="n">{r.name}</span>
            <span className="t"><i className={r.v < 0 ? 'neg' : ''} style={{ width: `${Math.max(1, (Math.abs(r.v) / top) * 100)}%` }} /></span>
            <b>{pct(r.v)}</b>
            <em>{amount(r.v)}</em>
          </button>
        </li>
      ))}
      {rest.length > 0 && <li className="more">ほか{rest.length}件　{pct(rest.reduce((a, r) => a + r.v, 0))}</li>}
      {neg && <li className="more">マイナス（返品など）の行があるため、割合は出していません</li>}
    </ul>
  );
}

/**
 * どれが早く売れるか：行＝項目、列＝時間帯。マスの濃さは、その行の中での多さ（行ごとに、いちばん売れる時間＝いちばん濃い）。
 * 行ごとに基準をそろえるのは、売上の大きさではなく「いつ売れるか」の形を比べる図だから（大きさは「内訳」で見る）。
 * 右に「半分に届く時刻」。行を押すと、上の棒にその分を重ねる
 */
export function HeatRows({ hours, rows, hl, onPick, note, amount, expand, head = true, idle, tail = '半分', legend, marks: showMarks = true }: {
  hours: number[];
  /** vals：濃さの元（金額か数量）。q・a：時台ごとの数量と金額（なぞったときに読む） */
  rows: { id: number; name: string; /** 名前の右に出す一言（内訳のときの金額と割合） */ sub?: string; vals: number[]; q: number[]; a: number[]; half: string; /** なぞったときに読む文字（無ければ、金額と点数） */ say?: (k: number) => ReactNode }[];
  hl: number | null; onPick: (id: number) => void; note?: ReactNode; amount: (a: number) => string;
  /** 選んだ行のすぐ下に出すもの（その中の内訳。ドリルダウン） */ expand?: (id: number) => ReactNode;
  /** 時台の見出しと、下の説明を出す（内訳として中に出すときは出さない） */ head?: boolean;
  /** 何も読んでいないときに、読み出しの行に出す文字 */ idle?: string;
  /** 右の列の見出し（half に入れた文字の名前） */ tail?: string;
  /** 下の説明を入れ替える（値引など、売上でないものを出すとき） */ legend?: ReactNode;
  /** 30・50・80% と × の印を出す */ marks?: boolean;
}) {
  const uid = useId();
  const box = useRef<HTMLDivElement>(null);
  // 開いている行（内訳を下に出している行）。いくつでも開ける。押した行の開け閉めと、すべて開く・すべて閉じる
  const [open, setOpen] = useState<Set<number>>(() => new Set(hl != null ? [hl] : []));
  const ids = rows.map((r) => r.id);
  const allOpen = ids.length > 0 && ids.every((id) => open.has(id));
  const toggle = (id: number) => setOpen((o) => { const n = new Set(o); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  // なぞって読んでいるマス（行・時台）。指を離しても、最後に読んだマスを出しておく
  const [pk, setPk] = useState<{ r: number; k: number } | null>(null);
  const g = useRef<{ x: number; y: number; on: boolean; id: number } | null>(null);
  const scrubbed = useRef(false);
  // 濃さ：行の中のいちばん大きい値に対する割合。マイナスのマスは濃さを付けず、斜線の印にする（0 と見分ける）
  const share = rows.map((r) => { const m = Math.max(0, ...r.vals) || 1; return r.vals.map((x) => (x > 0 ? x / m : 0)); });
  const marks = rows.map((r) => marksOf(r.vals, r.q));
  const cols = `minmax(64px, 88px) repeat(${hours.length}, minmax(0, 1fr)) 44px`;
  const at = (x: number, y: number) => {
    const el = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-c]');
    // 中に出した内訳のマスは、内訳のほうで読む（自分の行のマスだけを読む）
    if (!el || el.dataset.u !== uid) return null;
    const [r, k] = el.dataset.c!.split(':').map(Number);
    return { r, k };
  };
  const read = (x: number, y: number) => { const p = at(x, y); if (p) setPk((o) => (o && o.r === p.r && o.k === p.k ? o : p)); };
  const down = (e: React.PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    g.current = { x: e.clientX, y: e.clientY, on: false, id: e.pointerId };
    scrubbed.current = false;
  };
  const move = (e: React.PointerEvent) => {
    const s = g.current;
    if (!s) return;
    if (!s.on) {
      const dx = Math.abs(e.clientX - s.x), dy = Math.abs(e.clientY - s.y);
      if (dy > 10 && dy > dx) { g.current = null; return; } // 縦に動かし始めたらスクロール
      if (dx < 6) return;
      s.on = true; scrubbed.current = true;
      try { box.current?.setPointerCapture(s.id); } catch { /* 取れなくても続ける */ }
    }
    read(e.clientX, e.clientY);
  };
  const end = () => { g.current = null; setTimeout(() => { scrubbed.current = false; }, 60); };
  const pr = pk && rows[pk.r] && pk.k < hours.length ? rows[pk.r] : null;
  const hl2 = (h: number) => (h >= 24 ? `翌${h - 24}時台` : `${h}時台`);
  return (
    <div className="gbh">
      <p className="gbs gbhp" aria-live="polite">{pr && pk
        ? <><b>{pr.name}</b>・{hl2(hours[pk.k])}　{pr.say ? pr.say(pk.k) : <><b>{amount(pr.a[pk.k] || 0)}</b>・{Math.round(pr.q[pk.k] || 0).toLocaleString()}点</>}</>
        : idle ?? '　'}</p>
      {expand && rows.length > 1 && (
        <p className="gbha"><button className="link" aria-pressed={allOpen} onClick={() => setOpen(allOpen ? new Set() : new Set(ids))}>{allOpen ? 'すべて閉じる' : 'すべて開く'}</button></p>
      )}
      <div ref={box} className="gbhb" onPointerDown={down} onPointerMove={move} onPointerUp={end} onPointerCancel={end}>
        {head && (
          <div className="gbhr hd" style={{ gridTemplateColumns: cols }} aria-hidden="true">
            <span />{hours.map((h, k) => <span key={h}>{k % 2 ? '' : h >= 24 ? h - 24 : h}</span>)}<span>{tail}</span>
          </div>
        )}
        {rows.map((r, n) => (
          <div key={r.id} className="gbhw">
          <button className={'gbhr' + (head ? '' : ' st') + (hl === r.id ? ' on' : '')} style={{ gridTemplateColumns: cols }} aria-pressed={hl === r.id}
            aria-expanded={expand ? open.has(r.id) : undefined}
            aria-label={`${r.name}：${tail === '半分' ? '半分に届くのは' : tail + ' '}${r.half}。押すと${expand ? 'その中の内訳を下に出す' : '選ぶ'}`}
            onClick={(e) => { if (scrubbed.current) return; read(e.clientX, e.clientY); if (!expand) { onPick(r.id); return; }
              // 開くときはその行を選ぶ（上の棒に重ねる）。閉じるときは、選んでいた行なら選ぶのもやめる
              const was = open.has(r.id); toggle(r.id); if (was ? hl === r.id : hl !== r.id) onPick(r.id); }}>
            <span className="n"><span>{r.name}</span>{r.sub && <small>{r.sub}</small>}</span>
            {share[n].map((u, k) => (
              <span key={k} data-c={`${n}:${k}`} data-u={uid} className={'c' + (pk && pk.r === n && pk.k === k ? ' gbread' : '')}>
                <span className={'bx' + (r.vals[k] < 0 ? ' neg' : '')}><i style={{ opacity: u > 0 ? (0.08 + 0.92 * u * u).toFixed(2) : 0 }} />{showMarks && marks[n].last === k && <b>×</b>}</span>
                {showMarks && <u>{marks[n].at.get(k)?.map((p) => <s key={p}>{p}</s>)}</u>}
              </span>
            ))}
            <em>{r.half}</em>
          </button>
          {expand && open.has(r.id) && expand(r.id)}
          </div>
        ))}
      </div>
      {head && <p className="gbn"><span className="sc" aria-hidden="true"><i style={{ opacity: 0.12 }} /><i style={{ opacity: 0.4 }} /><i style={{ opacity: 0.7 }} /><i /></span>{legend ?? <>濃いほど、その行の中でよく売れる時間（行ごとに、いちばん売れる時間がいちばん濃い）。下の数字＝売上の30・50・80%に届く時台、×＝最後に売れた時台{note}</>}</p>}
    </div>
  );
}

/** 増減の文字：＋／− と数字で示し、色は補助（▲▼は使わない。帳票の▲＝マイナスと混ざらないよう） */
export function Rate({ m }: { m: Move }) {
  const cls = m.diff > 0 ? ' up' : m.diff < 0 ? ' dn' : '';
  if (m.rate == null) return <b className={'mv' + cls}>{m.diff > 0 ? '新しく売れた' : '—'}</b>;
  const p = Math.abs(m.rate * 100);
  return <b className={'mv' + cls}>{m.diff > 0 ? '＋' : m.diff < 0 ? '−' : '±'}{p.toFixed(p < 10 ? 1 : 0)}%</b>;
}

/**
 * 何が伸びて、何が下がっているか：項目ごとに、週ごとの小さな棒（いちばん右が直近の週）・前の週からの動き（main）・添える数字（sub）。
 * 棒は売上の差なら売上、構成比の差なら構成比。並びは呼ぶ側で決める（差の大きい順）。押すと中へ
 */
export function MoveList({ rows, onPick, max = 30 }: {
  rows: { id: number; name: string; w: number[]; m: Move; main: ReactNode; sub: string; say: string }[]; onPick: (id: number, name: string) => void; max?: number;
}) {
  return (
    <ul className="gbm">
      {rows.slice(0, max).map((r) => {
        const rg = signedRange(r.w), n = Math.abs(r.m.streak);
        return (
          <li key={r.id}>
            <button onClick={() => onPick(r.id, r.name)} aria-label={`${r.name}：${r.say}${n >= 2 ? `、${n}週続けて${r.m.diff > 0 ? '伸びている' : '下がっている'}` : ''}。押すと中へ`}>
              <span className="n">{r.name}</span>
              <span className="sp" aria-hidden="true">{r.w.map((x, i) => <i key={i} className={x < 0 ? 'neg' : ''} style={{ ...signedAt(x, rg.top, rg.bot), left: `${(i * 100) / r.w.length}%`, width: `calc(${100 / r.w.length}% - 2px)` }} />)}</span>
              {r.main}
              <em>{r.sub}<small>{n >= 2 ? `${n}週続けて` : '　'}</small></em>
            </button>
          </li>
        );
      })}
      {rows.length > max && <li className="more">ほか{rows.length - max}件</li>}
    </ul>
  );
}
