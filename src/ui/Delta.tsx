// 比べる期間との比。＋／− と数字で示し、色は補助（帳票の▲＝マイナスと混ざらないよう▲▼は使わない）
import type { M } from '../lib/metrics';

/** 増減率を出すだけ。m：比較結果の増減率（cmpVal の rate。率は metrics.ts の diffRate で作られる。ここで計算しない） */
export function Delta({ m, label }: { m: M | null; label?: string }) {
  if (m == null || m.v == null) return <small className="dl na">{label ? label + ' ' : ''}—</small>;
  const p = m.v * 100, up = p >= 0.05, dn = p <= -0.05;
  return <small className={'dl' + (up ? ' up' : dn ? ' dn' : '')}>{label ? label + ' ' : ''}{up ? '＋' : dn ? '−' : '±'}{Math.abs(p).toFixed(Math.abs(p) < 10 ? 1 : 0)}%</small>;
}
