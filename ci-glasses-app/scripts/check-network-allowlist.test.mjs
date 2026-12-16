import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { checkNetworkAllowlist, PORTAL_ORIGIN } from './check-network-allowlist.mjs';

const manifest = (whitelist) => ({ permissions: [{ name: 'network', whitelist }] });

test('accepts exact Portal and bridge HTTPS origins for release', () => {
  assert.deepEqual(checkNetworkAllowlist(manifest([
    PORTAL_ORIGIN,
    'https://bridge.example.test:18787',
  ]), true), []);
});

test('rejects wildcards, bare hosts, paths, and HTTP destinations', () => {
  for (const origin of ['*', 'https://*.example.test', 'bridge.example.test',
    'https://bridge.example.test/path', 'http://bridge.example.test']) {
    assert.notDeepEqual(checkNetworkAllowlist(manifest([PORTAL_ORIGIN, origin])), [], origin);
  }
});

test('refuses a Portal-only release package and a missing Portal origin', () => {
  assert.match(checkNetworkAllowlist(manifest([PORTAL_ORIGIN]), true).join(' '), /Agent Hub origin/);
  assert.match(checkNetworkAllowlist(manifest(['https://bridge.example.test']), true).join(' '), /CI-Portal/);
});
