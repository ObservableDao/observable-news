// Static output only (architecture: "Astro, static output only, TypeScript").
// No inline scripts or styles are emitted, so the strict Content-Security-Policy
// in public/_headers applies without exceptions.
import { defineConfig } from 'astro/config';

export default defineConfig({
  output: 'static',
  site: 'https://observable-news.invalid',   // set when a hostname is approved
  trailingSlash: 'always',
  compressHTML: true,
  devToolbar: { enabled: false },
  build: { format: 'directory', inlineStylesheets: 'never', assets: '_astro' },
  vite: { build: { assetsInlineLimit: 0 } },
});
