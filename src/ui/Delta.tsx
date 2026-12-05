// 比べる期間との比。色だけに頼らず ▲▼ と数字で示す
import { ratio } from '../lib/compare';

export function Delta({ cur, base, label }: { cur: number | null; base: number | null | undefined; label?: string }) {
  const r = cur == null || base == null ? null : ratio(cur, base);
  if (r == null) return <small className="dl na">{label ? label + ' ' : ''}—</small>;
  const p = (r - 1) * 100, up = p >= 0.05, dn = p <= -0.05;
  return <small className={'dl' + (up ? ' up' : dn ? ' dn' : '')}>{label ? label + ' ' : ''}{up ? '▲' : dn ? '▼' : '±'}{Math.abs(p).toFixed(Math.abs(p) < 10 ? 1 : 0)}%</small>;
}
