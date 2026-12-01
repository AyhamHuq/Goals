import { unzipSync, strFromU8 } from 'fflate';
import { buildExportDownload, csvCell, resolveExportRange, toCsv } from '../exportService';

jest.mock('../../db/pool', () => ({ pool: { query: jest.fn() } }));
jest.mock('../../config', () => ({ config: { timezone: 'America/New_York' } }));

import { pool } from '../../db/pool';
const mockQuery = pool.query as jest.Mock;

const GROUP_ID = '22222222-2222-4222-8222-222222222222';
const EXPORT_ID = '66666666-6666-4666-8666-666666666666';

describe('csvCell', () => {
  it('quotes commas, quotes and newlines', () => {
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('line1\nline2')).toBe('"line1\nline2"');
  });

  it.each(['=SUM(A1)', '+1', '-2+3', '@cmd', '\tx'])('neutralises formula text %p', (text) => {
    expect(csvCell(text).replace(/^"/, '').startsWith("'")).toBe(true);
  });

  it('leaves numbers (including negatives) and empty values alone', () => {
    expect(csvCell(-0.2)).toBe('-0.2');
    expect(csvCell(null)).toBe('');
    expect(csvCell(undefined)).toBe('');
  });
});

describe('toCsv', () => {
  it('starts with a UTF-8 BOM and ends rows with CRLF', () => {
    const csv = toCsv(['Name', 'Amount'], [['Zoë', 5]]);
    expect(csv.startsWith('﻿')).toBe(true);
    expect(csv).toBe('﻿Name,Amount\r\nZoë,5\r\n');
  });
});

describe('resolveExportRange', () => {
  const today = '2026-12-01';

  it('"month" is the last full month', () => {
    expect(resolveExportRange('month', today)).toEqual({ label: 'November', from: '2026-11-01', to: '2026-11-30' });
  });

  it('"month" includes the year when it is not this year', () => {
    expect(resolveExportRange('month', '2027-01-05')).toEqual({ label: 'December 2026', from: '2026-12-01', to: '2026-12-31' });
  });

  it('"year" and "all"', () => {
    expect(resolveExportRange('year', today)).toEqual({ label: 'This year', from: '2026-01-01', to: today });
    expect(resolveExportRange('all', today)).toEqual({ label: 'All time', from: null, to: today });
  });

  it('"custom" needs two valid dates in order', () => {
    expect(resolveExportRange('custom', today, { from: '2026-03-01', to: '2026-03-31' })).toMatchObject({ from: '2026-03-01', to: '2026-03-31' });
    expect(resolveExportRange('custom', today, {})).toBeNull();
    expect(resolveExportRange('custom', today, { from: '2026-04-01', to: '2026-03-01' })).toBeNull();
    expect(resolveExportRange('custom', today, { from: 'yesterday', to: today })).toBeNull();
  });
});

describe('buildExportDownload', () => {
  beforeEach(() => mockQuery.mockReset());

  const record = (files: string[]) => ({
    rows: [{ files, range_label: 'November', from_date: '2026-11-01', to_date: '2026-11-30' }],
  });

  it('is null for another group’s export or a malformed id', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    expect(await buildExportDownload(GROUP_ID, EXPORT_ID)).toBeNull();
    expect(mockQuery.mock.calls[0][1]).toEqual([EXPORT_ID, GROUP_ID]);
    expect(await buildExportDownload(GROUP_ID, 'nope')).toBeNull();
  });

  it('one file downloads as a plain CSV, scoped to the group and the pinned dates', async () => {
    mockQuery
      .mockResolvedValueOnce(record(['activity']))
      .mockResolvedValueOnce({ rows: [{ day: '2026-11-03', member: 'Layla', title: '=evil()', category: 'Quran', value: '10', unit: 'pages', note: null }] });
    const result = await buildExportDownload(GROUP_ID, EXPORT_ID);
    expect(result).toMatchObject({ filename: 'activity-log.csv', contentType: 'text/csv; charset=utf-8' });
    const text = result!.body.toString('utf8');
    expect(text).toContain('Date,Member,Goal,Type,Amount,Unit,Note');
    expect(text).toContain("2026-11-03,Layla,'=evil(),Quran,10,pages,");
    expect(mockQuery.mock.calls[1][1]).toEqual([GROUP_ID, '2026-11-01', '2026-11-30']);
  });

  it('several files download as one zip of CSVs', async () => {
    mockQuery
      .mockResolvedValueOnce(record(['activity', 'goals']))
      .mockResolvedValue({ rows: [] });
    const result = await buildExportDownload(GROUP_ID, EXPORT_ID);
    expect(result).toMatchObject({ filename: 'goals-november.zip', contentType: 'application/zip' });
    const files = unzipSync(new Uint8Array(result!.body));
    expect(Object.keys(files).sort()).toEqual(['activity-log.csv', 'goals.csv']);
    expect(strFromU8(files['goals.csv'])).toContain('Member,Month,Goal');
  });

  it('"all time" has no lower bound', async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [{ files: ['weekly'], range_label: 'All time', from_date: null, to_date: '2026-12-01' }] })
      .mockResolvedValueOnce({ rows: [] });
    await buildExportDownload(GROUP_ID, EXPORT_ID);
    expect(mockQuery.mock.calls[1][1][1]).toBe('1900-01-01');
  });
});
