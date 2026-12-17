import { defineConfig } from 'vite';
import { readFileSync, writeFileSync } from 'node:fs';

const origin = process.env.G2_OWNER_ORIGIN;
if (
  !origin ||
  !/^https:\/\/[a-z0-9][a-z0-9-]*\.[a-z0-9-]+\.ts\.net:\d{2,5}$/.test(origin) ||
  new URL(origin).origin !== origin
)
  throw new Error('Set G2_OWNER_ORIGIN to the exact private tailnet HTTPS origin with port.');
const manifest = {
  package_id: 'com.companionintelligence.cibeta',
  name: 'CI Companion Beta',
  version: '0.7.0',
  edition: '202601',
  icon: 'icon.png',
  min_app_version: '2.2.10',
  min_sdk_version: '0.0.16',
  entrypoint: 'index.html',
  supported_languages: ['en'],
  permissions: [
    { name: 'g2-microphone', desc: 'Hold the G2 touchbar to ask your paired Hub.' },
    { name: 'phone-microphone', desc: 'Hold the phone button to ask your paired Hub.' },
    {
      name: 'network',
      desc: 'Pair with your private Hub for voice, chats and direct Memory recall.',
      whitelist: [origin],
    },
  ],
};

export default defineConfig({
  base: './',
  publicDir: false,
  define: { __OWNER__: JSON.stringify(origin), __VERSION__: JSON.stringify(manifest.version) },
  build: { target: 'es2020', emptyOutDir: true, modulePreload: false, sourcemap: false },
  plugins: [
    {
      name: 'private-beta',
      transformIndexHtml(html) {
        return html.replace('__BRIDGE__', origin);
      },
      generateBundle() {
        for (const [fileName, path] of Object.entries({
          'icon.png': 'beta/icon.png',
          'Manrope.txt': 'node_modules/@fontsource-variable/manrope/LICENSE',
          'SDK.txt': 'node_modules/@evenrealities/even_hub_sdk/LICENSE',
        }))
          this.emitFile({ type: 'asset', fileName, source: readFileSync(path) });
      },
      writeBundle() {
        writeFileSync('beta/app.json', JSON.stringify(manifest, null, 2) + '\n');
      },
    },
  ],
});
