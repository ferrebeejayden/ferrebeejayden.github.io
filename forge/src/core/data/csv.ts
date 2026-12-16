/** Small RFC 4180 CSV reader/writer (quotes, escaped quotes, CRLF, BOM, `,` `;` or tab delimiters). */

export function detectDelimiter(text: string): ',' | ';' | '\t' {
  const head = text.replace(/^﻿/, '').split(/\r?\n/, 1)[0] ?? '';
  const count = (ch: string) => {
    let n = 0;
    let q = false;
    for (const c of head) {
      if (c === '"') q = !q;
      else if (!q && c === ch) n++;
    }
    return n;
  };
  const counts = { ',': count(','), ';': count(';'), '\t': count('\t') } as const;
  return (Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0] as ',' | ';' | '\t') ?? ',';
}

export function parseCsv(input: string, delimiter = detectDelimiter(input)): string[][] {
  const text = input.replace(/^﻿/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
    } else if (c === '"' && field === '') quoted = true;
    else if (c === delimiter) {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      field = '';
      if (row.length > 1 || row[0] !== '') rows.push(row);
      row = [];
    } else field += c;
  }
  if (field !== '' || row.length) {
    row.push(field);
    if (row.length > 1 || row[0] !== '') rows.push(row);
  }
  return rows;
}

/** Rows as objects keyed by lower-cased, trimmed header names. */
export function csvObjects(text: string): { headers: string[]; rows: Record<string, string>[] } {
  const [header, ...body] = parseCsv(text);
  const headers = (header ?? []).map((h) => h.trim().toLowerCase());
  return { headers, rows: body.map((r) => Object.fromEntries(headers.map((h, i) => [h, unguardCell((r[i] ?? '').trim())]))) };
}

/**
 * Spreadsheet apps run a cell that starts with = + - @ (or tab / CR) as a formula, so text from
 * the user (a food name, a note) could run when the file is opened. Such text gets a leading
 * apostrophe, which spreadsheets show as plain text. Numbers, and text that is just a number
 * ("-2.5"), are left alone.
 */
const FORMULA_START = /^[=+\-@\t\r]/;
const PLAIN_NUMBER = /^[-+]?\d+(\.\d+)?$/;

export function guardCell(s: string): string {
  return FORMULA_START.test(s) && !PLAIN_NUMBER.test(s) ? `'${s}` : s;
}

/** Undoes guardCell when Forge reads its own CSV back. */
export function unguardCell(s: string): string {
  return s.length > 1 && s[0] === "'" && FORMULA_START.test(s.slice(1)) && !PLAIN_NUMBER.test(s.slice(1)) ? s.slice(1) : s;
}

const esc = (v: unknown): string => {
  if (v == null) return '';
  const s = typeof v === 'number' ? (Number.isFinite(v) ? String(Math.round(v * 1000) / 1000) : '') : guardCell(String(v));
  return /[",\r\n]/.test(s) || /^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function toCsv(headers: string[], rows: unknown[][]): string {
  return [headers, ...rows].map((r) => r.map(esc).join(',')).join('\r\n') + '\r\n';
}
