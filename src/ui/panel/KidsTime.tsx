// 時間の売れ方：内訳どうしの累積カーブ／ピーク時刻。選んだ項目は、その場で中身まで展開できる
import { useEffect, useMemo, useState } from 'react';
import type { Dataset } from '../../data/importer';
import { query } from '../../data/duck';
import { LV } from '../../state/store';
import { type Cell } from '../../lib/agg';
import { byKid, nodeHoursSql, reach, sumArrays, nodeName, type Node, type PanelData, type Row, type Scope } from '../../lib/scope';
import { EChart } from '../EChart';
import { cumCurvesOption, singleOption } from './charts';

export function KidsTime({ ds, data, ids, color, hl, setHl, mi, ox, line, setLine, sc, ex, fmt, dp, setDp }: {
  ds: Dataset; data: PanelData; ids: number[]; color: (id: number) => string;
  hl: number | null; setHl: (id: number | null) => void; mi: number; ox: (i: number) => boolean;
  line: 'cum' | 'disc'; setLine: (l: 'cum' | 'disc') => void;
  sc: Scope; ex: string[]; fmt: (x: number) => string;
  dp: Node[] | null; setDp: (d: Node[] | null) => void;
}) {
  const [mode, setMode] = useState<'cum' | 'peak'>('cum');
  const hs = ds.hours;
  const labels = hs.map(String);
  const ser = (id: number) => (data.kidsH.get(id) || []).map((c) => c[mi]);
  const nm = (id: number) => ds.levels[data.CL][id][0];
  const tap = (id: number) => setHl(hl === id ? null : id);

  const curves = useMemo(() => cumCurvesOption(ids, ser, color, nm, hl, labels, ox), [ids, data, hl, mi]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <section className="ch">
      <h4>時間の売れ方（{LV[data.CL]}の比較）<small>{mode === 'cum' ? '何時までに何%売れたか' : '点＝一番売れた時間、帯＝ピークの7割以上'}</small></h4>
      <div className="seg">
        <button aria-pressed={mode === 'cum'} onClick={() => setMode('cum')}>累積カーブ</button>
        <button aria-pressed={mode === 'peak'} onClick={() => setMode('peak')}>ピーク時刻</button>
      </div>
      {mode === 'cum'
        ? <EChart option={curves} height={180} onClick={(p) => p.seriesId != null && tap(Number(p.seriesId))} />
        : <PeakDots ids={ids} ser={ser} color={color} nm={nm} hl={hl} hs={hs} onTap={tap} />}
      {hl != null && ids.includes(hl) && dp && (
        <Detail ds={ds} dp={dp} setDp={setDp} color={color(hl)} mi={mi} ox={ox} line={line} setLine={setLine} sc={sc} ex={ex} fmt={fmt} onClose={() => setHl(null)} />
      )}
      <table className="tmtb">
        <thead><tr><th /><th>半分</th><th>8割</th><th>ピーク</th></tr></thead>
        <tbody>
          {ids.map((id) => {
            const a = ser(id), r5 = reach(a, 0.5), r8 = reach(a, 0.8), pk = a.indexOf(Math.max(...a));
            return (
              <tr key={id} className={hl === id ? 'on' : ''} onClick={() => tap(id)}>
                <th><i style={{ background: color(id) }} />{nm(id)}</th>
                <td>{r5 != null ? hs[r5] + '時台' : '—'}</td><td>{r8 != null ? hs[r8] + '時台' : '—'}</td><td>{pk >= 0 ? hs[pk] + '時台' : '—'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="hint">線・行をタップ → その{LV[data.CL]}の時間別＋{line === 'cum' ? '累積' : '値引率'}を開く（上のツリーマップ・棒グラフも連動）</p>
    </section>
  );
}

function PeakDots({ ids, ser, color, nm, hl, hs, onTap }: {
  ids: number[]; ser: (id: number) => number[]; color: (id: number) => string; nm: (id: number) => string;
  hl: number | null; hs: number[]; onTap: (id: number) => void;
}) {
  const W = 340, R = 8, T = 8, rowH = 24, L2 = 96, NH = hs.length, Ht = T + rowH * ids.length + 18;
  const x = (k: number) => L2 + ((W - L2 - R) * k) / Math.max(1, NH - 1);
  return (
    <svg className="tsv" viewBox={`0 0 ${W} ${Ht}`} role="img" aria-label="ピーク時刻">
      {hs.map((h, k) => (k % 2 ? null : (
        <g key={h}><line x1={x(k)} x2={x(k)} y1={T - 4} y2={Ht - 18} className="tg" /><text x={x(k)} y={Ht - 5} textAnchor="middle" className="tax">{h}</text></g>
      )))}
      {ids.map((id, j) => {
        const a = ser(id), mx = Math.max(...a), pk = a.indexOf(mx), yy = T + rowH * j + rowH / 2;
        let p = pk, q = pk;
        while (p > 0 && a[p - 1] >= mx * 0.7) p--;
        while (q < NH - 1 && a[q + 1] >= mx * 0.7) q++;
        return (
          <g key={id} onClick={() => onTap(id)} style={{ cursor: 'pointer' }}>
            <rect x={0} y={yy - rowH / 2} width={W} height={rowH} fill="transparent" />
            <g opacity={hl != null && hl !== id ? 0.25 : 1}>
              <text x={L2 - 6} y={yy + 4} textAnchor="end" className="tnm">{nm(id).slice(0, 8)}</text>
              <line x1={x(p)} x2={x(q)} y1={yy} y2={yy} stroke={color(id)} strokeOpacity={0.35} strokeWidth={8} strokeLinecap="round" />
              <circle cx={x(pk)} cy={yy} r={5} fill={color(id)} stroke="var(--zone)" strokeWidth={2} />
            </g>
          </g>
        );
      })}
    </svg>
  );
}

/** 選んだ項目の時間別と、その中身（一つ下の階層）。中身をタップすると、その場で一段深く */
function Detail({ ds, dp, setDp, color, mi, ox, line, setLine, sc, ex, fmt, onClose }: {
  ds: Dataset; dp: Node[]; setDp: (d: Node[]) => void; color: string; mi: number; ox: (i: number) => boolean;
  line: 'cum' | 'disc'; setLine: (l: 'cum' | 'disc') => void; sc: Scope; ex: string[]; fmt: (x: number) => string; onClose: () => void;
}) {
  const cur = dp[dp.length - 1];
  const [kids, setKids] = useState<Map<number, Cell[]> | null>(null);
  const [all, setAll] = useState(false);
  useEffect(() => {
    let alive = true;
    query(nodeHoursSql(ds, cur, sc, ex)).then((r) => { if (alive) setKids(byKid(ds, r as unknown as Row[], 'h')); });
    return () => { alive = false; };
  }, [ds, cur[0], cur[1], sc, ex]); // eslint-disable-line react-hooks/exhaustive-deps
  const labels = ds.hours.map(String);
  const self = kids ? sumArrays(kids, ds.hours.length) : null;
  const opt = useMemo(() => (self ? singleOption(self, labels, mi, color, line, ox, fmt) : null), [kids, line, mi, color]); // eslint-disable-line react-hooks/exhaustive-deps
  const canIn = cur[0] < 3;
  const kl = kids && canIn ? [...kids.entries()].map(([k, c]) => ({ k, c, v: c.reduce((a, x) => a + x[mi], 0) })).filter((x) => x.v > 0).sort((a, b) => b.v - a.v) : [];
  const KT = kl.reduce((a, x) => a + x.v, 0) || 1;
  const top = all ? kl : kl.slice(0, 6);
  return (
    <div className="tdet">
      <div className="tdh">
        <i style={{ background: color }} />
        <span className="tdc">{dp.map((n, j) => (j < dp.length - 1
          ? <span key={j}><button onClick={() => setDp(dp.slice(0, j + 1))}>{nodeName(ds, n)}</button><i>›</i></span>
          : <b key={j}>{nodeName(ds, n)}</b>))}</span>
        <button className="ib sm" aria-label="閉じる" onClick={onClose}>×</button>
      </div>
      <p className="tdl">
        <span><i style={{ background: color }} />時間ごとの{mi ? '金額' : '数量'}</span>
        <span className="lnt">
          <button aria-pressed={line === 'cum'} onClick={() => setLine('cum')}>累積</button>
          <button aria-pressed={line === 'disc'} className="d" onClick={() => setLine('disc')}>値引率</button>
        </span>
      </p>
      {opt ? <EChart option={opt} height={190} /> : <p className="mut">集計中…</p>}
      {canIn && kl.length > 0 && (
        <>
          <div className="tkh">中身（{LV[cur[0] + 1]}）をこの場で展開 <small>{cur[0] + 1 < 3 ? `タップでその${LV[cur[0] + 1]}へ` : ''}</small></div>
          <div className="tkl">
            {top.map(({ k, c, v }) => {
              const vs = c.map((x) => Math.max(0, x[mi])), m = Math.max(...vs) || 1, pk = vs.indexOf(Math.max(...vs));
              const deeper = cur[0] + 1 < 3;
              return (
                <button key={k} disabled={!deeper} onClick={() => deeper && setDp([...dp, [cur[0] + 1, k]])}>
                  <span className="tkn">{ds.levels[cur[0] + 1][k][0]}</span>
                  <span className="tkb">{vs.map((x, i) => <i key={i} style={{ height: `${Math.max(x ? 8 : 0, (x / m) * 100)}%`, opacity: ox(i) ? 0.3 : 1, background: color }} />)}</span>
                  <span className="tkv">{((v / KT) * 100).toFixed(v / KT < 0.1 ? 1 : 0)}%<small>{ds.hours[pk]}時台</small></span>
                  <em>{deeper ? '›' : ''}</em>
                </button>
              );
            })}
          </div>
          {kl.length > 6 && <button className="tkm" onClick={() => setAll(!all)}>{all ? '上位だけ表示' : `残り${kl.length - 6}件も表示`}</button>}
        </>
      )}
    </div>
  );
}
