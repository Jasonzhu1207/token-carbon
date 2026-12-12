// Check the actual anonymous registry response. Never run the downloaded package.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';

const root = new URL('../', import.meta.url);

export async function checkPublished(folder = root, request = fetch) {
  const { name, version } = JSON.parse(readFileSync(new URL('package.json', folder), 'utf8'));
  assert.equal(name, 'token-carbon');
  assert.match(version, /^\d+\.\d+\.\d+$/);
  const filename = `${name}-${version}.tgz`;
  const archive = readFileSync(new URL(filename, folder));
  const integrity = 'sha512-' + createHash('sha512').update(archive).digest('base64');
  const registry = `https://registry.npmjs.org/${name}`;
  const url = `${registry}/-/${filename}`;
  const read = async target => {
    for (let attempt = 0; ; attempt++) {
      let response;
      try {
        response = await request(target, {
          signal: AbortSignal.timeout(15_000), redirect: 'error', headers: { 'cache-control': 'no-cache' }
        });
        if (response.status === 200) return Buffer.from(await response.arrayBuffer());
        await response.body?.cancel();
      } catch (err) {
        if (attempt === 2) {
          const reason = err.cause?.code || err.name;
          throw new Error(`Cannot reach npm (${reason}). Retry verification later without republishing.`);
        }
      }
      if (response && response.status !== 200 && (response.status < 500 || attempt === 2)) {
        throw new Error(`npm returned HTTP ${response.status}. Check registry availability before retrying verification.`);
      }
      await delay(attempt ? 6000 : 1500);
    }
  };
  const latest = JSON.parse((await read(registry + '/latest')).toString('utf8'));
  assert.equal(latest.name, name);
  if (latest.version !== version) {
    throw new Error(`npm latest is ${latest.version}. Expected ${version}. If just published, wait for the registry and recheck without republishing.`);
  }
  assert.equal(latest.dist.tarball, url, 'Unexpected registry tarball URL');
  assert.equal(latest.dist.integrity, integrity, 'Registry integrity does not match the tested archive');
  const published = await read(url);
  assert.ok(archive.equals(published), 'Published archive differs from the local file');
  return `npm latest OK: ${name}@${version}, ${archive.length} bytes identical to the local archive`;
}
