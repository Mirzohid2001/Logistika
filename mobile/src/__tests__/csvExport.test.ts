import {
  buildCsv,
  buildExportFileName,
  collectCsvColumns,
  escapeCsvCell,
  extractExportRows,
  isValidExportDate,
} from '../utils/csvExport';

describe('csvExport', () => {
  it('escapes delimiters, quotes and newlines', () => {
    expect(escapeCsvCell('plain')).toBe('plain');
    expect(escapeCsvCell('a,b')).toBe('"a,b"');
    expect(escapeCsvCell('say "hi"')).toBe('"say ""hi"""');
    expect(escapeCsvCell('line1\nline2')).toBe('"line1\nline2"');
    expect(escapeCsvCell(null)).toBe('');
    expect(escapeCsvCell(undefined)).toBe('');
    expect(escapeCsvCell(42)).toBe('42');
    expect(escapeCsvCell(-5)).toBe('-5');
  });

  it('neutralises spreadsheet formulas in text cells', () => {
    expect(escapeCsvCell('=HYPERLINK("x")')).toBe('"\'=HYPERLINK(""x"")"');
    expect(escapeCsvCell('+998901234567')).toBe("'+998901234567");
    expect(escapeCsvCell('@cmd')).toBe("'@cmd");
  });

  it('builds a CSV with headers in the given column order', () => {
    const csv = buildCsv(
      [
        { id: 1, order_id: 10, notes: 'Тошкент, склад' },
        { id: 2, order_id: 11, notes: '' },
      ],
      { columns: ['order_id', 'id', 'notes'], headers: { order_id: 'ID заказа' } },
    );
    expect(csv).toBe('ID заказа,id,notes\r\n10,1,"Тошкент, склад"\r\n11,2,');
  });

  it('collects columns from all rows and prefixes a BOM on request', () => {
    const rows = [{ a: 1 }, { b: 2, a: 3 }];
    expect(collectCsvColumns(rows)).toEqual(['a', 'b']);
    const csv = buildCsv(rows, { bom: true });
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv.slice(1)).toBe('a,b\r\n1,\r\n3,2');
  });

  it('returns an empty string for no rows and no columns', () => {
    expect(buildCsv([])).toBe('');
  });

  it('extracts rows from the export JSON response', () => {
    expect(extractExportRows({ data: [{ id: 1 }, null, 'x'], format: 'excel' })).toEqual([{ id: 1 }]);
    expect(extractExportRows([{ id: 2 }])).toEqual([{ id: 2 }]);
    expect(extractExportRows({ message: 'nothing' })).toEqual([]);
    expect(extractExportRows(null)).toEqual([]);
  });

  it('builds dated file names', () => {
    expect(buildExportFileName('updater_logs', new Date(2026, 11, 4))).toBe('updater_logs_2026-12-04.csv');
    expect(buildExportFileName('bad name/..', new Date(2026, 0, 9))).toBe('bad_name__2026-01-09.csv');
  });

  it('validates optional YYYY-MM-DD dates', () => {
    expect(isValidExportDate('')).toBe(true);
    expect(isValidExportDate('  ')).toBe(true);
    expect(isValidExportDate('2026-02-28')).toBe(true);
    expect(isValidExportDate('2026-02-30')).toBe(false);
    expect(isValidExportDate('2026-2-3')).toBe(false);
    expect(isValidExportDate('03.02.2026')).toBe(false);
  });
});
