/** Import/export of term–definition lists (the tab/comma text format flashcard sites use, and CSV). */

export type TermSeparator = 'tab' | 'comma' | 'semicolon' | 'dash' | 'custom';
export type RowSeparator = 'newline' | 'semicolon' | 'custom';

export type ParsedRow = { term: string; definition: string };

function termSep(kind: TermSeparator, custom: string) {
  if (kind === 'tab') return '\t';
  if (kind === 'comma') return ',';
  if (kind === 'semicolon') return ';';
  if (kind === 'dash') return ' - ';
  return custom;
}

function rowSep(kind: RowSeparator, custom: string) {
  if (kind === 'newline') return '\n';
  if (kind === 'semicolon') return ';';
  return custom;
}

/** Text pasted from a spreadsheet or an export: one card per row, term and definition split once. */
export function parseText(
  text: string,
  options: { term: TermSeparator; row: RowSeparator; customTerm?: string; customRow?: string },
): ParsedRow[] {
  const ts = termSep(options.term, options.customTerm ?? '');
  const rs = rowSep(options.row, options.customRow ?? '');
  if (!ts || !rs) return [];
  const normalized = text.replace(/\r\n?/g, '\n');
  const rows: ParsedRow[] = [];
  for (const raw of normalized.split(rs)) {
    const line = raw.trim();
    if (!line) continue;
    const at = line.indexOf(ts);
    const term = (at === -1 ? line : line.slice(0, at)).trim();
    const definition = (at === -1 ? '' : line.slice(at + ts.length)).trim();
    if (term) rows.push({ term: term.slice(0, 400), definition: definition.slice(0, 1000) });
  }
  return rows;
}

/** The same format back: what a flashcard site's import box accepts. */
export function toText(
  rows: ParsedRow[],
  options: { term: TermSeparator; row: RowSeparator; customTerm?: string; customRow?: string },
) {
  const ts = termSep(options.term, options.customTerm ?? '') || '\t';
  const rs = rowSep(options.row, options.customRow ?? '') || '\n';
  const clean = (value: string) => value.replace(/[\t\r\n]+/g, ' ').trim();
  return rows.map((row) => `${clean(row.term)}${ts}${clean(row.definition)}`).join(rs);
}

/** RFC 4180 CSV: quoted fields, doubled quotes, newlines inside quotes. */
export function parseCsv(text: string): string[][] {
  const out: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  const src = text.replace(/^﻿/, '');
  // A file saved by Excel in some locales uses ";" instead of ",".
  const firstLine = src.split(/\r?\n/, 1)[0] ?? '';
  const delimiter = (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ';' : ',';
  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i += 1;
        } else quoted = false;
      } else field += ch;
    } else if (ch === '"' && field === '') quoted = true;
    else if (ch === delimiter) {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i += 1;
      row.push(field);
      out.push(row);
      row = [];
      field = '';
    } else field += ch;
  }
  if (field !== '' || row.length) {
    row.push(field);
    out.push(row);
  }
  return out.filter((cells) => cells.some((cell) => cell.trim()));
}

const HEADER_TERMS = ['term', 'word', 'front', 'слово', 'термин', 'sana', 'wort', 'mot', 'palabra', 'parola', 'słowo'];

/** CSV rows to cards: first column the term, second the definition; a header row is skipped. */
export function csvToRows(text: string): ParsedRow[] {
  const table = parseCsv(text);
  if (table.length && HEADER_TERMS.includes((table[0][0] ?? '').trim().toLowerCase())) table.shift();
  return table
    .map((cells) => ({ term: (cells[0] ?? '').trim().slice(0, 400), definition: (cells[1] ?? '').trim().slice(0, 1000) }))
    .filter((row) => row.term);
}

function csvField(value: string) {
  return /[",\n\r;]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

export function toCsv(rows: Array<ParsedRow & { explanation?: string; context?: string }>) {
  const lines = [['term', 'definition', 'explanation', 'context'].join(',')];
  for (const row of rows) {
    lines.push(
      [row.term, row.definition, row.explanation ?? '', row.context ?? ''].map((value) => csvField(value)).join(','),
    );
  }
  // BOM so Excel opens Cyrillic and other non-Latin text correctly.
  return `﻿${lines.join('\r\n')}\r\n`;
}

export function downloadFile(name: string, content: string, type: string) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function fileSlug(title: string) {
  return (
    title
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^\p{L}\p{N}]+/gu, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'vocabulary'
  );
}
