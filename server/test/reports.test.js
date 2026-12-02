import assert from 'node:assert/strict';
import test from 'node:test';

import {
  parseReportOptions,
  runReport,
  toCsv,
} from '../src/report-service.js';
import { ValidationError } from '../src/validation.js';

test('report options validate date ranges, pagination, and export format', () => {
  assert.deepEqual(parseReportOptions({
    from: '2026-01-01',
    to: '2026-01-31',
    page: '2',
    pageSize: '50',
    format: 'csv',
  }), {
    from: '2026-01-01',
    to: '2026-01-31',
    page: 2,
    pageSize: 50,
    format: 'csv',
  });

  for (const query of [
    { from: '2026-02-30' },
    { from: '2026-02-02', to: '2026-02-01' },
    { page: '0' },
    { pageSize: '101' },
    { format: 'xlsx' },
  ]) {
    assert.throws(() => parseReportOptions(query), ValidationError);
  }
});

test('farmer report binds inclusive date filters and bounded pagination', async () => {
  const calls = [];
  const pool = {
    async query(sql, values) {
      calls.push({ sql, values });
      if (sql.startsWith('SELECT COUNT(*)')) {
        return { rows: [{ total: 1 }], rowCount: 1 };
      }
      return {
        rows: [{ farmerId: 'farmer-1', fullName: 'Test Farmer' }],
        rowCount: 1,
      };
    },
  };

  const report = await runReport(pool, 'farmers', parseReportOptions({
    from: '2026-01-01',
    to: '2026-01-31',
    page: '2',
    pageSize: '10',
  }));

  assert.equal(calls.length, 2);
  assert.deepEqual(calls[0].values, ['2026-01-01', '2026-01-31']);
  assert.match(calls[0].sql, /farmers\.created_at >= \$1::date/);
  assert.match(calls[0].sql, /farmers\.created_at < \$2::date \+ INTERVAL '1 day'/);
  assert.deepEqual(calls[1].values, ['2026-01-01', '2026-01-31', 10, 10]);
  assert.equal(report.pagination.total, 1);
  assert.equal(report.pagination.page, 2);
  assert.equal(report.rows[0].farmerId, 'farmer-1');
});

test('CSV export escapes quotes and protects spreadsheet formula cells', () => {
  const csv = toCsv({
    columns: ['name', 'notes', 'amount'],
    rows: [{
      name: 'Farmer "One"',
      notes: '=HYPERLINK("https://example.com")',
      amount: 120,
    }],
  });

  assert.equal(
    csv,
    `"name","notes","amount"\r\n"Farmer ""One""","'=HYPERLINK(""https://example.com"")","120"`,
  );
});

test('CSV export retains headers when the selected page has no rows', () => {
  assert.equal(
    toCsv({ columns: ['farmerId', 'fullName'], rows: [] }),
    '"farmerId","fullName"',
  );
});


test('agent performance date filters stay on the purchase join and retain inactive agents', async () => {
  const calls = [];
  const pool = {
    async query(sql, values) {
      calls.push({ sql, values });
      return { rows: [], rowCount: 2 };
    },
  };

  const report = await runReport(pool, 'agent-performance', parseReportOptions({
    from: '2026-03-01',
    to: '2026-03-31',
  }));

  assert.equal(report.pagination.total, 2);
  assert.deepEqual(calls[0].values, ['2026-03-01', '2026-03-31']);
  assert.match(calls[0].sql, /LEFT JOIN cocoa_purchases AS purchases ON purchases\.purchased_by = users\.id AND purchases\.created_at >= \$1::date AND purchases\.created_at < \$2::date/);
  assert.doesNotMatch(calls[0].sql, /WHERE/);
});

test('field officer date filters are applied independently to farmer and farm activity joins', async () => {
  const calls = [];
  const pool = {
    async query(sql, values) {
      calls.push({ sql, values });
      return { rows: [], rowCount: 1 };
    },
  };

  await runReport(pool, 'field-officer-performance', parseReportOptions({
    to: '2026-03-31',
  }));

  assert.deepEqual(calls[0].values, ['2026-03-31']);
  assert.match(calls[0].sql, /LEFT JOIN farmers ON farmers\.registered_by = users\.id AND farmers\.created_at < \$1::date/);
  assert.match(calls[0].sql, /LEFT JOIN farms ON farms\.registered_by = users\.id AND farms\.created_at < \$1::date/);
  assert.doesNotMatch(calls[0].sql, /WHERE/);
});
