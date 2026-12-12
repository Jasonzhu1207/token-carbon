import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { checkPublished } from '../scripts/check-published.mjs';

function setup(t) {
  const temp = mkdtempSync(path.join(os.tmpdir(), 'token-carbon published '));
  t.after(() => rmSync(temp, { force: true, recursive: true }));
  const archive = randomBytes(512);
  const folder = pathToFileURL(temp + path.sep);
  const name = 'token-carbon', version = '1.3.0';
  const filename = `${name}-${version}.tgz`;
  writeFileSync(path.join(temp, filename), archive);
  writeFileSync(path.join(temp, 'package.json'), JSON.stringify({ name, version }));
  const latest = {
    name, version, dist: {
      integrity: 'sha512-' + createHash('sha512').update(archive).digest('base64'),
      tarball: `https://registry.npmjs.org/${name}/-/${filename}`
    }
  };
  return { folder, latest, archive };
}

test('release verification reads only the official registry and compares the complete file', async t => {
  const { folder, latest, archive } = setup(t);
  const visited = [];
  const request = async (url, options) => {
    visited.push(url);
    assert.equal(options.redirect, 'error');
    return url === latest.dist.tarball ? new Response(archive) : Response.json(latest);
  };
  assert.match(await checkPublished(folder, request), /npm latest OK/);
  assert.deepEqual(visited, ['https://registry.npmjs.org/token-carbon/latest', latest.dist.tarball]);
  archive[0] ^= 1;
  await assert.rejects(checkPublished(folder, request), /differs from the local file/);
});

test('release verification stops before download on stale versions, changed hashes or external URLs', async t => {
  const { folder, latest } = setup(t);
  for (const [changes, pattern] of [
    [{ version: '1.2.1' }, /without republishing/],
    [{ dist: { ...latest.dist, integrity: 'changed' } }, /integrity/],
    [{ dist: { ...latest.dist, tarball: 'https://example.invalid/test.tgz' } }, /Unexpected registry tarball URL/]
  ]) {
    let n = 0;
    await assert.rejects(checkPublished(folder, async () => {
      n++;
      return Response.json({ ...latest, ...changes });
    }), pattern);
    assert.equal(n, 1);
  }
});
