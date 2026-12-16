import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';

// Public target. Bring in only the icon, font licence, and the Even SDK licence.
export default defineConfig({
  base: './',
  publicDir: false,
  build: { target: 'es2020', emptyOutDir: true, modulePreload: false },
  plugins: [{
    name: 'offline-assets',
    generateBundle() {
      for (const [fileName, path] of Object.entries({
        'icon.png': 'public/icon.png',
        'Manrope.txt': 'node_modules/@fontsource-variable/manrope/LICENSE',
        'SDK.txt': 'node_modules/@evenrealities/even_hub_sdk/LICENSE',
      })) this.emitFile({ type: 'asset', fileName, source: readFileSync(path) });
    },
  }],
});
