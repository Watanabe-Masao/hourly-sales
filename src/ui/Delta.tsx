// 比べる期間との比。＋／− と数字で示し、色は補助（帳票の▲＝マイナスと混ざらないよう▲▼は使わない）
import { ratio } from '../lib/compare';

export function Delta({ cur, base, label }: { cur: number | null; base: number | null | undefined; label?: string }) {
  const r = cur == null || base == null ? null : ratio(cur, base);
  if (r == null) return <small className="dl na">{label ? label + ' ' : ''}—</small>;
  const p = (r - 1) * 100, up = p >= 0.05, dn = p <= -0.05;
  return <small className={'dl' + (up ? ' up' : dn ? ' dn' : '')}>{label ? label + ' ' : ''}{up ? '＋' : dn ? '−' : '±'}{Math.abs(p).toFixed(Math.abs(p) < 10 ? 1 : 0)}%</small>;
}
