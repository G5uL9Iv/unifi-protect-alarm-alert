// Tests that the version is the same everywhere it is written down. Sends nothing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (name) => readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');

test('version: package.json, package-lock.json and the newest CHANGELOG entry agree', () => {
  const { version } = JSON.parse(read('package.json'));
  const lock = JSON.parse(read('package-lock.json'));
  assert.match(version, /^\d+\.\d+\.\d+$/);
  assert.equal(lock.version, version, 'package-lock.json');
  assert.equal(lock.packages[''].version, version, 'package-lock.json, packages[""]');
  const newest = /^## (\S+) \(\d{4}-\d{2}-\d{2}\)$/m.exec(read('CHANGELOG.md'));
  assert.equal(newest?.[1], version, 'the first "## x.y.z (date)" heading in CHANGELOG.md');
});
