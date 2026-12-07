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

/**
 * 数の欄を読む。空欄は 0（この CSV は、売れなかった時台を空欄で出す）。
 * それ以外は、カンマ区切りの整数（マイナス可）だけを受け付ける。読めない値・小数は、黙って 0 にしたり切り捨てたりせず null を返す
 * （呼ぶ側で、ファイル・行・列を添えてエラーにする）
 */
export function cellNum(s: string | undefined): number | null {
  const t = (s ?? '').trim();
  if (!t) return 0;
  if (!/^-?(\d{1,3}(,\d{3})+|\d+)$/.test(t)) return null;
  const v = Number(t.replace(/,/g, ''));
  return Number.isSafeInteger(v) ? v : null;
}

export function codeName(s: string): [string, string] {
  const i = s.indexOf(':');
  const code = i >= 0 ? s.slice(0, i).trim() : '';
  const name = (i >= 0 ? s.slice(i + 1) : s).replace(/　/g, ' ').trim() || code;
  return [code, name];
}

/** 日付の欄を読む。暦に無い日（2月31日など）・曜日が合わない日は null */
export function parseDate(s: string): { ymd: string; label: string } | null {
  const m = s.match(/^\s*(\d{4})年(\d{1,2})月(\d{1,2})日\((.)\)\s*$/);
  if (!m) return null;
  const [y, mo, d] = [m[1], +m[2], +m[3]];
  const t = new Date(Date.UTC(+y, mo - 1, d));
  if (t.getUTCFullYear() !== +y || t.getUTCMonth() !== mo - 1 || t.getUTCDate() !== d) return null;
  if ('日月火水木金土'[t.getUTCDay()] !== m[4]) return null;
  return { ymd: `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`, label: `${mo}/${d}(${m[4]})` };
}

export class CsvError extends Error {}

/**
 * 1ファイル分（文字列）を読み取る。数字を黙って作り替えないよう、次のときはエラーにする（ファイル・行・列を添えて）：
 *  ・時間帯の列が無い・同じ時間帯の列が2つある
 *  ・数の欄が読めない（文字・小数）
 *  ・日付の欄が日付として読めない（暦に無い日・曜日が合わない）明細の行。列が足りない行
 *  ・行の合計と時間帯の和が合わない
 *  ・3行目の合計行（【期間】）と、明細の和が合わない（どの列でも。ファイルの途中が欠けた・余分な行が混じった、を見つける）
 * 空の行は飛ばす
 */
export function parseSalesCsv(text: string, store: string, file = '', /** 時間帯の列（読んだ時台を入れて返す） */ hoursOut?: number[]): Rec[] {
  const rows = splitCsv(text.replace(/^\uFEFF/, ''));
  if (rows.length < 3) throw new CsvError(`${file}: 行が足りません`);
  const [h1, h2] = rows;
  const cols: { h: number; i: number }[] = [];
  for (let i = 5; i < h1.length; i++) {
    const m = (h1[i] || '').match(/^(\d{1,2}):00$/);
    if (m && h2[i] === '数量') {
      if (cols.some((c) => c.h === +m[1])) throw new CsvError(`${file}: ${m[1]}時の列が2つあります（${i + 1}列目）`);
      cols.push({ h: +m[1], i });
    }
  }
  if (!cols.length) throw new CsvError(`${file}: 時間帯の列が見つかりません`);
  hoursOut?.push(...cols.map((c) => c.h));
  const W = cols[cols.length - 1].i + 3; // 読む列の数（最後の時間帯の値引まで）
  const label = (i: number) => (i < 8 ? `合計の${['数量', '金額', '値引'][i - 5]}` : `${h1[i - ((i - 5) % 3)] || ''} の${['数量', '金額', '値引'][(i - 5) % 3]}`);
  const read = (row: string[], i: number, r: number) => {
    const v = cellNum(row[i]);
    if (v == null) throw new CsvError(`${file} ${r + 1}行目・${i + 1}列目（${label(i)}）：数として読めません「${row[i]}」`);
    return v;
  };
  const out: Rec[] = [];
  let total: number[] | null = null;
  const sum = new Array<number>(W).fill(0);
  for (let r = 2; r < rows.length; r++) {
    const row = rows[r];
    if (!row || row.every((x) => !x.trim())) continue;
    if (row[0] === '【期間】') { total = Array.from({ length: W }, (_, i) => (i < 5 ? 0 : read(row, i, r))); continue; }
    if (row.length < W) throw new CsvError(`${file} ${r + 1}行目：列が足りません（${row.length}列。${W}列あるはずです）`);
    const dt = parseDate(row[0]);
    if (!dt) throw new CsvError(`${file} ${r + 1}行目：日付として読めません「${row[0]}」`);
    for (let i = 5; i < W; i++) sum[i] += read(row, i, r);
    const hours = [];
    for (const { h, i } of cols) {
      const q = read(row, i, r), a = read(row, i + 1, r), d = read(row, i + 2, r);
      if (q || a || d) hours.push({ h, q, a, d });
    }
    const tot = [read(row, 5, r), read(row, 6, r), read(row, 7, r)];
    const hs = [0, 0, 0];
    for (const x of hours) { hs[0] += x.q; hs[1] += x.a; hs[2] += x.d; }
    if (tot[0] !== hs[0] || tot[1] !== hs[1] || tot[2] !== hs[2])
      throw new CsvError(`${file} ${r + 1}行目：合計と時間帯の和が合いません`);
    out.push({ store, ...dt, dept: codeName(row[1]), line: codeName(row[2]), cls: codeName(row[3]), item: codeName(row[4]), hours });
  }
  if (total) {
    const bad = sum.findIndex((x, i) => i >= 5 && x !== total![i]);
    if (bad >= 0) throw new CsvError(`${file}：合計行（3行目）と明細の和が合いません（${label(bad)}：合計行 ${total[bad].toLocaleString()}・明細の和 ${sum[bad].toLocaleString()}）。ファイルの途中が欠けているか、余分な行が混じっていないか確かめてください`);
  }
  return out;
}
