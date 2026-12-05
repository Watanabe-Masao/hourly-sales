// 名前・コードで部門・ライン・クラス・商品を探す（全角半角・大文字小文字・ひらがなカタカナを区別しない）

export type Hit = { l: number; id: number; name: string; up: string; amt: number };

/** 比べるための形にそろえる：全角英数→半角、小文字、カタカナ→ひらがな、空白なし */
export function norm(s: string): string {
  return s.normalize('NFKC').toLowerCase().replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60)).replace(/\s+/g, '');
}

/** 階層ごとの、データ全体の金額（同じ名前が並ぶとき、よく売れているものを先に出すため） */
export function levelAmounts(ds: { levels: unknown[][]; facts: { dept: Int32Array; line: Int32Array; cls: Int32Array; item: Int32Array; a: Float64Array } }): Float64Array[] {
  const out = ds.levels.map((arr) => new Float64Array(arr.length));
  const cols = [ds.facts.dept, ds.facts.line, ds.facts.cls, ds.facts.item];
  const a = ds.facts.a;
  for (let i = 0; i < a.length; i++) for (let l = 0; l < 4; l++) out[l][cols[l][i]] += a[i];
  return out;
}

/** 空白で区切った語をすべて含むもの。名前の頭で合うもの → 商品 → よく売れているもの の順 */
export function searchNodes(levels: [string, number, string][][], q: string, limit = 60, amts?: Float64Array[], only?: number): { hits: Hit[]; more: number } {
  const ws = q.split(/[\s　]+/).map(norm).filter(Boolean);
  if (!ws.length) return { hits: [], more: 0 };
  const found: (Hit & { s: number })[] = [];
  levels.forEach((arr, l) => (only != null && l !== only ? undefined : arr.forEach(([name, , code], id) => {
    const n = norm(name);
    if (!ws.every((w) => n.includes(w) || code === w || norm(code).startsWith(w))) return;
    const s = (n.startsWith(ws[0]) ? 0 : 10) + (3 - l);
    found.push({ l, id, name, up: '', s, amt: amts?.[l][id] ?? 0 });
  })));
  found.sort((a, b) => a.s - b.s || b.amt - a.amt || a.name.length - b.name.length || a.name.localeCompare(b.name, 'ja'));
  const hits = found.slice(0, limit).map(({ s: _s, ...h }) => {
    const ups: string[] = [];
    let p = levels[h.l][h.id][1];
    for (let k = h.l - 1; k >= 0 && p >= 0; k--) { ups.unshift(levels[k][p][0]); p = levels[k][p][1]; }
    return { ...h, up: ups.join(' › ') };
  });
  return { hits, more: Math.max(0, found.length - limit) };
}
