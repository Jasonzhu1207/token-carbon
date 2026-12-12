import test from 'node:test';
import assert from 'node:assert/strict';
import { TimeFilter } from '../src/collectors/time-filter.mjs';

test('TimeFilter - default follows the local year, including rollover', () => {
  for (const year of [2026, 2027, 2028]) {
    const f = new TimeFilter({ now: new Date(year, 1, 1) });
    assert.equal(f.isAll, false);
    assert.equal(f.labelZh, `${year} 年度`);
    assert.equal(f.since.getTime(), +new Date(year, 0, 1));
    assert.equal(f.until.getTime(), +new Date(year + 1, 0, 1) - 1);
    assert.ok(f.includes(f.since) && f.includes(f.until));
    assert.equal(f.includes(+f.since - 1), false);
    assert.equal(f.includes(+f.until + 1), false);
    assert.equal(f.getSqlSecondsFilter('time').params[1], +new Date(year + 1, 0, 1) / 1000 - 1);
  }
});

test('TimeFilter - rejects invalid and ambiguous ranges', () => {
  for (const opts of [{since:'2026-02-29'}, {until:'2026-13-01'}, {days:NaN}, {days:0}, {days:0.5},
    {year:23}, {year:2026, days:7}, {since:'2026-05-02', until:'2026-05-01'}]) {
    assert.throws(() => new TimeFilter(opts), RangeError);
  }
  const day = new TimeFilter({since:'2026-12-12', until:'2026-12-12'});
  assert.equal(day.labelZh, '2026-12-12 至 2026-12-12');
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
