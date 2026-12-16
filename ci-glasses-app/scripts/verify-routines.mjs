import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const manifest = JSON.parse(readFileSync('routines/app.json', 'utf8'));
assert.equal(manifest.package_id, 'com.companionintelligence.ciglasses');
assert.equal(manifest.name, 'CI Companion');
assert.deepEqual(manifest.permissions, []);
const files = readdirSync('routines/dist', {recursive: true, withFileTypes: true}).filter(file => file.isFile());
for (const required of ['index.html', 'icon.png', 'Manrope.txt', 'SDK.txt']) {
  assert(files.some(file => file.name === required), 'Missing ' + required);
}
for (const file of files) {
  assert(/\.(?:js|html|css|png|woff2|txt)$/.test(file.name), 'Unexpected file ' + file.name);
  if (!/\.(?:js|html|css)$/.test(file.name)) continue;
  const source = readFileSync(join(file.parentPath, file.name),'utf8');
  assert.doesNotMatch(source, /ci0\.pw|companionintel\.com|hub\.ci\.computer|ci-glasses-bridge|staging|\/api\/auth|\/v1\/chat|\.getUserMedia\(|sendBeacon\(|\bfetch\(|new (WebSocket|XMLHttpRequest)\(/i);
  if (file.name.endsWith('.html')) {
    assert(source.includes("connect-src ipc://localhost;"));
    assert.doesNotMatch(source, /(?:src|href)=["'](?:https?:)?\/\//);
  }
}
console.log('CI Companion ' + manifest.version + ' · ' + files.length + ' offline files, zero requested permissions');
