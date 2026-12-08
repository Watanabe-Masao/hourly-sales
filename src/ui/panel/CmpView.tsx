// グラフの「並べる」：今見ているもの（基準）と、並べる相手を、同じ時台・同じ指標で並べる（CA01〜CA09）。
// 並べる相手は共通の設定（表の指定の cmp）。グラフの種類（時間帯・内訳・日別…）を変えても、この欄は残る
import { PopBar } from '../PopBar';
import { selLabel } from '../../lib/datesel';
import { useMemo } from 'react';
import { useSql } from '../../data/useSql';
import { useApp } from '../../state/store';
import { cmpLabel, cmpSides, mixNote, parseCmp, SD, storeMix, type Sides } from '../../lib/compare';
import { signedAt, signedRange } from './GraphB';
import { pct, scaled } from '../../lib/metrics';
import { cmpResult, cmpResultKey, sidesStatus, statusText } from '../../lib/cmpres';
import { numVal, type Cell } from '../../lib/agg';
import { nodeName, sideDaysSql, sideHoursSql, type Scope } from '../../lib/scope';
import { autoGrain, buckets, GRAIN_LABEL, mapBucket, shiftBucket, type Bucket } from '../../lib/grain';
import type { Cond } from '../../lib/cond';
import { hLabel, ymdText } from '../../lib/period';
import { money, fmtQty } from '../../lib/fmt';
import { SqlNote } from '../SqlNote';

type Row = { x: number; q: number; a: number; disc?: number; dx?: number };

export function CmpView({ sc, cond, mi, onChange, onOff, hourOnly }: { sc: Scope; cond: Cond; mi: 0 | 1; /** 比べるタブの中では無し（相手はその画面の上で選ぶ） */ onChange?: () => void; onOff: () => void;
  /** 時間帯の見方：時台ごとの A・B・差だけ（並べ方の切り替えは出さず、表を開いて出す） */ hourOnly?: boolean }) {
  const ds = useApp((s) => s.ds)!;
  const v = useApp((s) => s.v);
  const set = useApp((s) => s.set);
  const c = parseCmp(v.cmp);
  // 基準の期間は、範囲が持つ正本（sc.sel）。日の並びから推さない（UI72c-02）
  const sides = useMemo<Sides | null>(() => cmpSides(ds, c, sc.sel, sc.store, sc.node, v.cpop), [ds, v.cmp, v.cpop, sc]); // eslint-disable-line react-hooks/exhaustive-deps
  // 条件は、両方に共通・基準だけ・相手だけに分けて当てる（絞り込みは基準だけ。表と同じ sideWhere。UI71b-03・UI71c-01）
  // 並べ方（時間帯・日・週・月。CA04）。日・週・月は日ごとに取って、まとまりに足す
  // 並べ方：時間帯か日付か（cg）。日付のときの日・週・月は、表・グラフの日別と共通の設定（dg）
  // 日付で並べるときの日・週・月は期間の長さで決める（autoGrain）。1日だけなら時間帯だけ（日付で並べても1本にしかならない）
  const multi = !!sides && new Set(sides.curYmds).size > 1;
  const g: 'h' | 'd' | 'w' | 'm' = hourOnly || v.cg === 'h' || !v.cg || !multi ? 'h' : v.dg ?? autoGrain(ds, sides!.curYmds);
  // 合計か1日平均か：表・グラフと共通の設定（v.per）。長さの違う期間の上の数字だけは、いつも1日平均（UI71-01）
  const perDay = v.per === 'day';
  const sq = g === 'h' ? sideHoursSql : sideDaysSql;
  const q = useSql(sides ? [sq(ds, c, sides.curNode, sides.cur, sc.hours, cond, 'cur'), sq(ds, c, sides.baseNode, sides.base, sc.hours, cond, 'base')] : null,
    ([a, b]) => ({ cur: a as unknown as Row[], base: b as unknown as Row[] }));
  if (c.k === 'off') return null;
  const name = cmpLabel(ds, c, (n) => nodeName(ds, n));
  // 数量の1日平均は小数を出す（表と同じ fmtQty。UI76-09）
  const fmt = (x: number) => (mi ? money(x, v.unit) : `${fmtQty(x)}点`);
  const sum = (r: Row[]) => r.reduce((s, x) => s + Number(mi ? x.a : x.q), 0);
  const byH = (r: Row[]) => new Map(r.map((x) => [Number(x.x), Number(mi ? x.a : x.q)]));
  const curName = `${nodeName(ds, sc.node)}・${sc.store < 0 ? '全店' : ds.stores[sc.store] + '店'}・${selLabel(ds, sc.sel)}`;
  const baseName = !sides ? name
    : c.k === 'node' ? `${nodeName(ds, sides.baseNode)}（同じ店・日付）`
    : c.k === 'store' ? `${name}（同じ日付）`
    : `${name}${sides.baseYmds.length ? `：${ymdText(sides.baseYmds)}` : ''}`;
  const head = (
    <div className="cvh">
      <span><b>比べる</b>：A と B（<b>{name}</b>）（{hLabel(sc.hours, ds.hours)}・{mi ? '金額' : '数量'}）</span>
      {onChange && <button onClick={onChange}>変える</button>}<button onClick={onOff}>やめる</button>
    </div>
  );
  // 記録が無い側は 0 として並べない（記録なし・未取込は 0 円ではない。UI71-02）。
  // 片方だけ無いときは、枠と記録のある側の値は残し、差だけ出さない（UI72b-05）
  if (!sides || (!sides.base.length && !sides.cur.length)) {
    // 比べる組が無くても、比べ方は変えられるようにする（UI76-01）
    return <section className="ch cv">{head}{sides && <PopBar sides={sides} />}<p className="gbs">{sides ? statusText(sidesStatus(sides), curName, baseName) : 'どちらの側にも、記録のある店×日がありません。0 とは違うので、差は出しません'}</p></section>;
  }
  const noCur = !sides.cur.length, noBase = !sides.base.length;
  // 今の相手の集計が届くまで、前の相手の数字は出さない（名前だけ新しく、数字が前のまま、を作らない。UI71b-02）
  const d = q.fresh ? q.data : null;
  // 長さの違う期間は、上の数字・差・時台ごとの棒と表をすべて1日平均（記録のある日あたり）にそろえる（UI71-01）
  // 上の数字と、棒・表は、計算の段階から別々に（UI74-03）。
  //  ・棒・表：利用者の選んだ尺度（合計／1日平均）だけに従う
  //  ・上の数字：選んだ尺度。ただし長さの違う期間は、比べるための補助として1日平均（そう書く。UI71-01）
  // 1日平均は共通の scaled（元の合計 ÷ 記録のある日。0日なら算出不可）
  const topPer: 'sum' | 'day' = sides.perDay || perDay ? 'day' : 'sum', barPer: 'sum' | 'day' = perDay ? 'day' : 'sum';
  // 上の数字・差・増減率は、比較結果の正本（lib/cmpres.ts。表の並べる欄と同じ作り方）から読む。ここで差や率を計算しない
  // 元の集計値は、数量・金額・値引・外税値引の4つとも持つ（表と同じ形。UI77-07）
  const cell = (r: Row[]): Cell => { const t: Cell = [0, 0, 0, 0] as Cell; for (const x of r) { t[0] += Number(x.q); t[1] += Number(x.a); t[2] += Number(x.disc ?? 0); t[3] += Number(x.dx ?? 0); } return t; };
  // 鮮度の key は表と同じ作り方（比べ方・尺度・指標と、範囲の条件すべて。UI77-06）
  const res = d ? cmpResult(ds, sides, cell(d.cur), cell(d.base), mi ? 'a' : 'q', perDay ? 'day' : 'sum', cmpResultKey({ ...v, metric: mi ? 'a' : 'q' }, JSON.stringify([sc.sel.spec, sc.store, sc.node, sc.hours, cond, g]))) : null;
  const A = res?.val.cur.v ?? 0, B = res?.val.base.v ?? 0;
  const scaleMap = (m: Map<number, number>, days: number) => new Map([...m].map(([h, x]) => [h, scaled(x, days, barPer).shown.v ?? 0]));
  const hc = d ? scaleMap(byH(d.cur), sides.curDays) : new Map<number, number>(), hb = d ? scaleMap(byH(d.base), sides.baseDays) : new Map<number, number>();
  // 並べる枠（slot）：時間帯なら同じ時台どうし。日・週・月は、それぞれの側の暦で先に枠を作り、何番目どうしで並べる
  // （前週なら「今週の1日目と前週の1日目」。項目・店なら同じ日どうし）。記録の無い枠も消さない（消すと何番目がずれる。UI72-01）。
  // 枠に記録のある日が無ければ「記録なし」（0 にしない）
  type Slot = { key: string; label: string; x: number | null; y: number | null; nx: number; ny: number; sx: number; sy: number; tick: string };
  // 合計か1日平均か（UI72-05）。自動：並べた枠の記録のある日の数が1組でも違えば、どの枠も1日平均（1つのグラフに合計と平均を混ぜない）
  let slotAvg = false, slotUneven = false;
  const slots: Slot[] = (() => {
    if (g === 'h') return sc.hours.map((h) => ({ key: String(h), label: `${h}時台`, x: noCur ? null : hc.get(h) ?? 0, y: noBase ? null : hb.get(h) ?? 0, nx: 0, ny: 0, sx: 0, sy: 0, tick: h % 2 ? '' : String(h >= 24 ? h - 24 : h) }));
    const dc = d ? byH(d.cur) : new Map<number, number>(), db = d ? byH(d.base) : new Map<number, number>();
    const rc = new Set(sides.cur.map((x) => x % SD)), rb = new Set(sides.base.map((x) => x % SD));
    // 相手の枠：相対（前日・前週・前の期間）は、基準の枠の日をずらしたもの（週の切れ目を相手の暦で作り直さない。UI72b-01）。
    // 選んだ期間は、相手の暦で枠を作り何番目どうし。店・項目は同じ枠
    // 2つの側で年が違えば、どちらの枠にも年を書く（UI72b-08）
    const yr = new Set([...sides.curYmds, ...sides.baseYmds].map((y) => y.slice(0, 4))).size > 1;
    const bc = buckets(ds, sides.curYmds, g, yr);
    // 対応日で比べる選んだ期間は、日の対応（dayMap）で相手の枠を作る（日・週・月を切り替えても対応を変えない。UI76-02）
    const bb = sides.shift != null ? bc.map((b) => shiftBucket(ds, b, sides.shift!, yr)) : sides.dayMap ? bc.map((b) => mapBucket(ds, b, (y) => sides.dayMap!.get(y) ?? null, yr)) : c.k === 'dates' ? buckets(ds, sides.baseYmds, g, yr) : bc;
    const recN = (b: Bucket | undefined, r: Set<number>) => (b ? b.dates.filter((k) => r.has(k)).length : 0);
    const n = Math.max(bc.length, bb.length);
    slotUneven = Array.from({ length: n }, (_, i) => i).some((i) => recN(bc[i], rc) && recN(bb[i], rb) && recN(bc[i], rc) !== recN(bb[i], rb));
    slotAvg = perDay;
    const val = (b: Bucket | undefined, m: Map<number, number>, r: Set<number>) => {
      const k = recN(b, r);
      if (!b || !k) return null;
      const t = b.dates.filter((x) => r.has(x)).reduce((s, x) => s + (m.get(x) ?? 0), 0);
      return scaled(t, k, slotAvg ? 'day' : 'sum').shown.v;
    };
    return Array.from({ length: n }, (_, i) => {
      const a = bc[i], b = bb[i], la = a ? a.label + (a.partial ? '（一部）' : '') : '—', lb = b ? b.label + (b.partial ? '（一部）' : '') : '—';
      return { key: String(i), label: la === lb ? la : `${la}／${lb}`, x: val(a, dc, rc), y: val(b, db, rb), nx: recN(a, rc), ny: recN(b, rb), sx: a?.span ?? 0, sy: b?.span ?? 0, tick: n > 10 && i % 2 ? '' : (a ?? b)!.label.split('〜')[0] };
    });
  })();
  const rg = signedRange(slots.flatMap((s) => [s.x ?? 0, s.y ?? 0]));
  const zb = rg.top - rg.bot ? (-rg.bot / (rg.top - rg.bot)) * 100 : 0;
  const mix = storeMix(sides);
  const longDiff = sides.perDay;
  // 尺度の表示は、実際の計算から決める（INV-T05）。上の数字と、棒・表（枠）は別々に書く（UI72b-03）
  const topAvg = topPer === 'day', barAvg = g === 'h' ? barPer === 'day' : slotAvg;
  const barScale = barAvg ? '1日平均（記録のある日あたり）' : '合計';
  // 比べた店×日に絞った合計か（通常の実績の合計と区別して書く。UI77-10）
  const limCur = !!sides.popCount && sides.popCount.curUsed < sides.popCount.curAll || (!!sides.pairs && !sides.pairs.full);
  const dif = res?.val.diff.v ?? null, r = res?.val.rate ?? { v: null, why: 'empty' as const };
  const nSD = (x: number[]) => `${new Set(x.map((y) => Math.floor(y / SD))).size}店・${x.length}店×日・${new Set(x.map((y) => y % SD)).size}日`;
  return (
    <section className="ch cv">
      {head}
      {/* 比べる顔ぶれ（日付の相手）：切り替えと、どの店×日で比べているか。集計の有無に関係なく出す（UI76-01） */}
      <SqlNote q={q} what="並べる集計" />
      {/* 集計の失敗・待ちは、比較結果の状態の文で出す（0 にしない。UI77-02） */}
      {!d ? <><p className={'mut' + (q.error ? ' neg' : '')}>{statusText(q.error ? 'error' : 'pending', curName, baseName)}{q.error ? `：${q.error}` : ''}</p></> : <>
        <div className="cvt">
          <div><span>A{topAvg ? (perDay ? '（1日平均）' : '（比べるための1日平均）') : '（合計）'}</span><b>{noCur ? <small className="mut">記録なし</small> : fmt(A)}</b><small>{curName}{limCur ? '（比べた店×日だけの合計。上の見出しの合計とは違います）' : ''}</small></div>
          <div><span>B{topAvg ? (perDay ? '（1日平均）' : '（比べるための1日平均）') : '（合計）'}</span><b>{noBase ? <small className="mut">記録なし</small> : fmt(B)}</b><small>{baseName}</small></div>
          {dif == null ? <div><span>差</span><b>—</b><small>片方に記録がありません</small></div> : <div><span>{longDiff ? '1日平均の差' : '差'}</span><b className={dif > 0 ? 'up' : dif < 0 ? 'dn' : ''}>{dif > 0 ? '＋' : dif < 0 ? '−' : '±'}{fmt(Math.abs(dif))}</b><small>増減率 {pct(r, { digits: 1 })}</small></div>}
        </div>
        {sc.store < 0 && !mix.sameDays && (sides.pop !== 'all' || mix.same) && <p className="gbn neg">{mixNote(ds, mix)}</p>}
        {res && res.status !== 'ok' && <p className={'gbn' + (res.status === 'net-zero' ? '' : ' neg')}>{statusText(res.status, curName, baseName)}{noCur || noBase ? '。枠と記録のある側の値は出します' : ''}</p>}
        {sides.part === 'base-in-cur' && <p className="gbn neg">B（{baseName.replace(/（.*$/, '')}）は A（{c.k === 'store' ? '全店' : nodeName(ds, sc.node)}）の内訳です。別々のものどうしではないので、差は「内訳を除いた残り」です</p>}
        {sides.part === 'cur-in-base' && <p className="gbn neg">A（{nodeName(ds, sc.node)}）は B（{nodeName(ds, sides.baseNode)}）の内訳です。別々のものどうしではありません</p>}
        {/* 数え方の説明は、答え（上の数字）のあとにたたんでおく。意味が変わる注意（neg）と状態は外に出したまま */}
        <details className="ctd cvhow">
          <summary>どう数えた？</summary>
          {/* 比べる顔ぶれ（数え方）は、既定で答えを出し、変えたいときだけここで（UI76-01） */}
          <PopBar sides={sides} />
          {c.k === 'store' && sides.pairs && !sides.pairs.full && <p className="gbn">両方の店に記録がある日だけで並べています（{sides.pairs.want}日のうち{sides.pairs.n}日）</p>}
          <p className="gbn">数えた範囲：A {nSD(sides.cur)}／B {nSD(sides.base)}</p>
          {c.k === 'node' && cond.sel.some((x) => x.length) && <p className="gbn">絞り込みは今の側だけに当てています（相手は {nodeName(ds, sides.baseNode)} 全体。除外は両方に当てています）</p>}
          {longDiff && <p className="gbn">日数が違うので、上の数字・差・増減率は1日平均（記録のある日あたり）です。合計：今 {fmt(d ? sum(d.cur) : 0)}・相手 {fmt(d ? sum(d.base) : 0)}</p>}
          <p className="gbn"><b>棒と表：{barScale}</b>{topAvg !== barAvg ? '（上の数字とは尺度が違います）' : ''}</p>
        </details>
        {/* 時間帯か日付か：2日以上のときだけ（1日なら意味が無いので出さない） */}
        {multi && !hourOnly && (
          <div className="gbq cvg" role="group" aria-label="並べ方">
            {(['h', 'd'] as const).map((k) => <button key={k} aria-pressed={k === 'h' ? g === 'h' : g !== 'h'} onClick={() => set({ cg: k })}>{k === 'h' ? '時間帯' : '日付'}</button>)}
          </div>
        )}
        {g !== 'h' && !slotAvg && slotUneven && <p className="gbn neg">記録のある日の数が違う枠があります。合計は日数の違いも含みます</p>}
        {g !== 'h' && <p className="gbn">{g === 'd' ? '日' : g === 'w' ? '週（月曜はじまり）' : '月'}のまとまりを、{sides.shift != null || sides.dayMap ? '今の側の枠で作り、相手は対応する日（' + (sides.shift != null ? `${sides.shift}日前` : 'i 番目の日どうし') + '）で並べています' : 'それぞれの側の何番目どうしで並べています'}{c.k === 'node' || c.k === 'store' ? '（同じ日付）' : ''}。日数が足りないまとまりは「一部」</p>}
        <div className="cvb" role="img" aria-label={`${g === 'h' ? '時台' : GRAIN_LABEL[g]}に今と${name}を並べた棒`}>
          {slots.map((s) => (
            <div key={s.key} className="cvc">
              <i className="z" style={{ bottom: `${zb}%` }} />
              {/* 記録なし＝点線の枠、0＝細い線（UI72b-06） */}
              {s.x == null ? <i className="a nr" style={{ bottom: `${zb}%` }} /> : <i className={'a' + (s.x < 0 ? ' neg' : '') + (s.x === 0 ? ' zr' : '')} style={signedAt(s.x, rg.top, rg.bot)} />}
              {s.y == null ? <i className="b nr" style={{ bottom: `${zb}%` }} /> : <i className={'b' + (s.y < 0 ? ' neg' : '') + (s.y === 0 ? ' zr' : '')} style={signedAt(s.y, rg.top, rg.bot)} />}
              <em>{s.tick}</em>
            </div>
          ))}
        </div>
        <p className="cvl"><i className="a" />A　<i className="b" />B（{name}）　<i className="nr" />記録なし　細い線＝0</p>
        <details className="ctd" open={hourOnly || undefined}>
          <summary>表で見る（{g === 'h' ? '時台ごと' : GRAIN_LABEL[g]}・{barAvg ? '1日平均' : '合計'}）</summary>
          <table className="ctb">
            <thead><tr><th>{barAvg ? '1日平均' : '合計'}</th><th>A</th><th>B</th><th>差</th>{g !== 'h' && <th>記録のある日</th>}</tr></thead>
            <tbody>
              {slots.map((s) => (
                <tr key={s.key}><th>{s.label}</th><td>{s.x == null ? <small className="mut">記録なし</small> : fmt(s.x)}</td><td>{s.y == null ? <small className="mut">記録なし</small> : fmt(s.y)}</td>
                  <td>{(() => { const dv = numVal(s.x, s.y).diff.v; return dv == null ? '—' : `${dv > 0 ? '＋' : dv < 0 ? '−' : '±'}${fmt(Math.abs(dv))}`; })()}</td>{g !== 'h' && <td><small>今 {s.sx ? `${s.nx}/${s.sx}日` : '—'}・相手 {s.sy ? `${s.ny}/${s.sy}日` : '—'}</small></td>}</tr>
              ))}
            </tbody>
          </table>
        </details>
      </>}
    </section>
  );
}
