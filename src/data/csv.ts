// 時間帯別売上CSV（cp932）の読み取り
// 1行目：時間帯の見出し（"09:00" など）、2行目：数量／金額／値引（金額）、3行目：合計行、4行目以降が明細
// 明細の列：0=日付 "2026年01月01日(木)"、1=部門、2=ライン、3=クラス、4=商品（どれも "コード:名前"）、5〜7=合計、以降は時間帯ごとに3列

export type Rec = {
  store: string;
  ymd: string; // "2026-01-01"
  label: string; // "1/1(木)"
  dept: [string, string];
  line: [string, string];
  cls: [string, string];
  item: [string, string];
  hours: { h: number; q: number; a: number; d: number }[];
};

/** CSV の1行を分割（ダブルクォート対応） */
export function splitCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cur = '';
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') {
        if (text[i + 1] === '"') { cur += '"'; i++; } else q = false;
      } else cur += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cur); cur = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cur); rows.push(row); row = []; cur = '';
    } else cur += c;
  }
  if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
  return rows;
}

const num = (s: string | undefined) => {
  if (!s) return 0;
  const v = Number(s.replace(/,/g, '').trim());
  return Number.isFinite(v) ? Math.trunc(v) : 0;
};

export function codeName(s: string): [string, string] {
  const i = s.indexOf(':');
  const code = i >= 0 ? s.slice(0, i).trim() : '';
  const name = (i >= 0 ? s.slice(i + 1) : s).replace(/　/g, ' ').trim() || code;
  return [code, name];
}

export function parseDate(s: string): { ymd: string; label: string } | null {
  const m = s.match(/(\d+)年(\d+)月(\d+)日\((.)\)/);
  if (!m) return null;
  const [y, mo, d] = [m[1], +m[2], +m[3]];
  return { ymd: `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`, label: `${mo}/${d}(${m[4]})` };
}

export class CsvError extends Error {}

/** 1ファイル分（文字列）を読み取る。合計と時間帯の和が合わない行があればエラー */
export function parseSalesCsv(text: string, store: string, file = ''): Rec[] {
  const rows = splitCsv(text.replace(/^﻿/, ''));
  if (rows.length < 3) throw new CsvError(`${file}: 行が足りません`);
  const [h1, h2] = rows;
  const cols: { h: number; i: number }[] = [];
  for (let i = 5; i < h1.length; i++) {
    const m = (h1[i] || '').match(/^(\d{1,2}):00$/);
    if (m && h2[i] === '数量') cols.push({ h: +m[1], i });
  }
  if (!cols.length) throw new CsvError(`${file}: 時間帯の列が見つかりません`);
  const out: Rec[] = [];
  for (let r = 2; r < rows.length; r++) {
    const row = rows[r];
    if (!row || row.length < 8 || row[0] === '【期間】') continue;
    const dt = parseDate(row[0]);
    if (!dt) continue;
    const hours = [];
    for (const { h, i } of cols) {
      const q = num(row[i]), a = num(row[i + 1]), d = num(row[i + 2]);
      if (q || a || d) hours.push({ h, q, a, d });
    }
    const tot = [num(row[5]), num(row[6]), num(row[7])];
    const sum = [0, 0, 0];
    for (const x of hours) { sum[0] += x.q; sum[1] += x.a; sum[2] += x.d; }
    if (tot[0] !== sum[0] || tot[1] !== sum[1] || tot[2] !== sum[2])
      throw new CsvError(`${file} ${r + 1}行目：合計と時間帯の和が合いません`);
    out.push({ store, ...dt, dept: codeName(row[1]), line: codeName(row[2]), cls: codeName(row[3]), item: codeName(row[4]), hours });
  }
  return out;
}
