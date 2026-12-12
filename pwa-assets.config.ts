import { defineConfig, minimal2023Preset } from '@vite-pwa/assets-generator/config';

// Generates the PNG icons and favicon.ico next to the source image in public/.
// Re-run `npx pwa-assets-generator` after changing public/icon.svg, then commit the output.
export default defineConfig({
  preset: minimal2023Preset,
  images: ['public/icon.svg'],
});
