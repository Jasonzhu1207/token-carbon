import test from 'node:test';
import assert from 'node:assert/strict';
import { TimeFilter } from '../src/collectors/time-filter.mjs';

test('TimeFilter - Default is the fixed 2026 calendar year, whatever today is', () => {
  for (const now of [new Date('2026-06-15T12:00:00Z'), new Date('2027-03-01T00:00:00Z')]) {
    const filter = new TimeFilter({ now });

    assert.equal(filter.isAll, false);
    assert.equal(filter.since.getFullYear(), 2026);
    assert.equal(filter.since.getMonth(), 0);
    assert.equal(filter.since.getDate(), 1);
    assert.equal(filter.until.getFullYear(), 2026);
    assert.equal(filter.until.getMonth(), 11);
    assert.equal(filter.until.getDate(), 31);
    assert.equal(filter.labelZh, '2026 年度');

    assert.equal(filter.includes('2026-03-01T00:00:00Z'), true);
    assert.equal(filter.includes('2026-12-15T00:00:00Z'), true);
    assert.equal(filter.includes('2025-12-15T00:00:00Z'), false);
    assert.equal(filter.includes('2027-01-15T00:00:00Z'), false);
  }
});

test('TimeFilter - All flag includes everything', () => {
  const filter = new TimeFilter({ all: true });
  assert.equal(filter.isAll, true);
  assert.equal(filter.includes('1970-01-01T00:00:00Z'), true);
  assert.equal(filter.includes('2024-05-01T00:00:00Z'), true);
  assert.equal(filter.includes('2099-01-01T00:00:00Z'), true);
});

test('TimeFilter - Last N days', () => {
  const fixedNow = new Date('2026-10-10T00:00:00Z');
  const filter = new TimeFilter({ days: 7, now: fixedNow });

  // 7 days ago is 2026-10-03T00:00:00Z
  assert.equal(filter.includes('2026-10-05T00:00:00Z'), true);
  assert.equal(filter.includes('2026-10-09T23:00:00Z'), true);
  assert.equal(filter.includes('2026-10-02T23:59:59Z'), false);
});

test('TimeFilter - Handles seconds, ms and ISO string formats', () => {
  const fixedNow = new Date('2026-06-01T00:00:00Z');
  const filter = new TimeFilter({ now: fixedNow });

  const validDate = new Date('2026-04-01T00:00:00Z');
  const validSec = Math.floor(validDate.getTime() / 1000);
  const validMs = validDate.getTime();

  assert.equal(filter.includes(validDate), true);
  assert.equal(filter.includes(validSec), true);
  assert.equal(filter.includes(validMs), true);
  assert.equal(filter.includes('2026-04-01T00:00:00Z'), true);
  assert.equal(filter.includes(null), false);
  assert.equal(filter.includes(undefined), false);
  assert.equal(filter.includes('invalid-date'), false);
  assert.equal(filter.includes(new Date(NaN)), false);
});

test('TimeFilter - Date-only string boundaries include full end-of-day', () => {
  const filter = new TimeFilter({
    since: '2026-05-10',
    until: '2026-05-10'
  });

  // Morning of 2026-05-10
  const morning = new Date(2026, 4, 10, 8, 30, 0).getTime();
  // Evening of 2026-05-10
  const evening = new Date(2026, 4, 10, 23, 30, 0).getTime();
  // Next day
  const nextDay = new Date(2026, 4, 11, 0, 1, 0).getTime();

  assert.equal(filter.includes(morning), true);
  assert.equal(filter.includes(evening), true);
  assert.equal(filter.includes(nextDay), false);
});

test('TimeFilter - SQL clauses generation', () => {
  const filter = new TimeFilter({
    since: '2026-01-01T00:00:00Z',
    until: '2026-12-31T23:59:59Z'
  });

  const sec = filter.getSqlSecondsFilter('created_at');
  assert.ok(sec.clause.includes('created_at >= ?'));
  assert.ok(sec.clause.includes('created_at <= ?'));
  assert.equal(sec.params.length, 2);

  const ms = filter.getSqlMsFilter('time_created');
  assert.ok(ms.clause.includes('time_created >= ?'));
  assert.ok(ms.clause.includes('time_created <= ?'));
  assert.equal(ms.params.length, 2);
});
