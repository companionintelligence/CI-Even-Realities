import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { checkNetworkAllowlist, PORTAL_ORIGIN, DEV_PORTAL_ORIGIN, STAGING_PORTAL_ORIGIN } from './check-network-allowlist.mjs';

const manifest = (whitelist) => ({ permissions: [{ name: 'network', whitelist }] });

test('accepts the syntax of Portal and a second HTTPS origin', () => {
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
  assert.match(checkNetworkAllowlist(manifest([PORTAL_ORIGIN]), true).join(' '), /Agent Hub/);
  assert.match(checkNetworkAllowlist(manifest([DEV_PORTAL_ORIGIN]), true).join(' '), /Agent Hub/);
  assert.match(checkNetworkAllowlist(manifest([STAGING_PORTAL_ORIGIN]), true).join(' '), /Agent Hub/);
  assert.match(checkNetworkAllowlist(manifest([PORTAL_ORIGIN, DEV_PORTAL_ORIGIN]), true).join(' '), /Agent Hub/);
  assert.match(checkNetworkAllowlist(manifest([PORTAL_ORIGIN, DEV_PORTAL_ORIGIN, STAGING_PORTAL_ORIGIN]), true).join(' '), /Agent Hub/);
  assert.match(checkNetworkAllowlist(manifest(['https://bridge.example.test']), true).join(' '), /CI-Portal/);
});

test('accepts a dev Portal issuer with a distinct Bridge origin', () => {
  assert.deepEqual(checkNetworkAllowlist(manifest([
    DEV_PORTAL_ORIGIN,
    'https://bridge-dev.example.test',
  ]), true), []);
});

test('accepts a staging Portal issuer with a distinct Bridge origin', () => {
  assert.deepEqual(checkNetworkAllowlist(manifest([
    STAGING_PORTAL_ORIGIN,
    'https://bridge-staging.example.test',
  ]), true), []);
});

test('rejects duplicate network permissions instead of ignoring a later destination', () => {
  const duplicate = manifest([PORTAL_ORIGIN, 'https://bridge.example.test']);
  duplicate.permissions.push({ name: 'network', whitelist: ['*'] });
  assert.match(checkNetworkAllowlist(duplicate, true).join(' '), /exactly one network permission/);
});
