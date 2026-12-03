/**
 * Builds CSV on the device from the JSON rows the export endpoints return
 * (GET /dispatcher/export/ and /updater/export/ without `format`).
 */
export type CsvCell = string | number | boolean | null | undefined;
export type CsvRow = Record<string, unknown>;

export interface BuildCsvOptions {
  /** Column order; defaults to the keys of all rows in first-seen order. */
  columns?: string[];
  /** Header labels per column key; the key itself when missing. */
  headers?: Record<string, string>;
  /** Field separator. Comma by default. */
  delimiter?: string;
  /** Prefix a UTF-8 BOM so Excel shows Cyrillic/Uzbek text correctly. */
  bom?: boolean;
}

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

function cellToString(value: unknown): string {
  if (value === null || value === undefined) {
    return '';
  }
  if (typeof value === 'object') {
    try {
      return JSON.stringify(value);
    } catch {
      return String(value);
    }
  }
  return String(value);
}

export function escapeCsvCell(value: unknown, delimiter = ','): string {
  let text = cellToString(value);
  // Spreadsheet formula injection guard: text starting with =, +, -, @ is executed by Excel.
  if (typeof value === 'string' && FORMULA_PREFIX.test(text)) {
    text = `'${text}`;
  }
  const needsQuotes =
    text.includes(delimiter) || text.includes('"') || text.includes('\n') || text.includes('\r') || /^\s|\s$/.test(text);
  const escaped = text.replace(/"/g, '""');
  return needsQuotes ? `"${escaped}"` : escaped;
}

export function collectCsvColumns(rows: CsvRow[]): string[] {
  const seen = new Set<string>();
  const columns: string[] = [];
  for (const row of rows) {
    if (!row || typeof row !== 'object') {
      continue;
    }
    for (const key of Object.keys(row)) {
      if (!seen.has(key)) {
        seen.add(key);
        columns.push(key);
      }
    }
  }
  return columns;
}

export function buildCsv(rows: CsvRow[], options: BuildCsvOptions = {}): string {
  const delimiter = options.delimiter ?? ',';
  const safeRows = Array.isArray(rows) ? rows.filter((row) => row && typeof row === 'object') : [];
  const columns = options.columns ?? collectCsvColumns(safeRows);
  const lines: string[] = [];
  if (columns.length > 0) {
    lines.push(
      columns.map((key) => escapeCsvCell(options.headers?.[key] ?? key, delimiter)).join(delimiter),
    );
  }
  for (const row of safeRows) {
    lines.push(columns.map((key) => escapeCsvCell(row[key], delimiter)).join(delimiter));
  }
  const body = lines.join('\r\n');
  return options.bom ? `﻿${body}` : body;
}

/** Rows array from the export response ({data: [...], format, message}) or a bare array. */
export function extractExportRows(response: unknown): CsvRow[] {
  if (Array.isArray(response)) {
    return response.filter((row) => row && typeof row === 'object') as CsvRow[];
  }
  if (response && typeof response === 'object') {
    const data = (response as { data?: unknown }).data;
    if (Array.isArray(data)) {
      return data.filter((row) => row && typeof row === 'object') as CsvRow[];
    }
  }
  return [];
}

const pad = (n: number) => String(n).padStart(2, '0');

/** e.g. `dispatcher_assignments_2026-12-04.csv` */
export function buildExportFileName(prefix: string, date: Date = new Date()): string {
  const ymd = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  const safePrefix = prefix.replace(/[^a-z0-9_-]+/gi, '_') || 'export';
  return `${safePrefix}_${ymd}.csv`;
}

const YMD = /^\d{4}-\d{2}-\d{2}$/;

/** Empty is fine (no filter); otherwise must be a real YYYY-MM-DD date. */
export function isValidExportDate(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) {
    return true;
  }
  if (!YMD.test(trimmed)) {
    return false;
  }
  const [y, m, d] = trimmed.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}
