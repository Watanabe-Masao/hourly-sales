// 比べる期間との比。＋／− と数字で示し、色は補助（帳票の▲＝マイナスと混ざらないよう▲▼は使わない）
import { diffRate } from '../lib/metrics';

export function Delta({ cur, base, label }: { cur: number | null; base: number | null | undefined; label?: string }) {
  // 増減率は正本（metrics.ts の diffRate）。相手が 0 以下・基準がマイナスなら出さない（UI71b-06）
  const m = cur == null || base == null ? null : diffRate(cur, base);
  if (m == null || m.v == null) return <small className="dl na">{label ? label + ' ' : ''}—</small>;
  const p = m.v * 100, up = p >= 0.05, dn = p <= -0.05;
  return <small className={'dl' + (up ? ' up' : dn ? ' dn' : '')}>{label ? label + ' ' : ''}{up ? '＋' : dn ? '−' : '±'}{Math.abs(p).toFixed(Math.abs(p) < 10 ? 1 : 0)}%</small>;
}
