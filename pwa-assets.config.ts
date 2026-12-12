import { defineConfig, minimal2023Preset } from '@vite-pwa/assets-generator/config';

// Generates the PNG icons and favicon.ico next to the source image in public/.
// Re-run `npx pwa-assets-generator` after changing public/icon.svg, then commit the output.
//
// icon.svg is full-bleed (the gradient reaches every edge, the art sits inside the central 80%), so the apple-touch and
// maskable icons take it edge to edge: padding 0. The preset's default padding (0.3) on a white background is what made
// the home-screen icon a small orange tile in a white frame. iOS rounds the corners of the apple-touch icon itself, and
// a maskable icon is cropped by the system. The background is the colour halfway down the gradient, only a fallback:
// with no padding the image covers the whole canvas. The transparent icons (pwa-*.png, favicon.ico) keep the preset's padding.
const EDGE = '#ffbc66';

export default defineConfig({
  preset: {
    ...minimal2023Preset,
    apple: { ...minimal2023Preset.apple, padding: 0, resizeOptions: { fit: 'contain', background: EDGE } },
    maskable: { ...minimal2023Preset.maskable, padding: 0, resizeOptions: { fit: 'contain', background: EDGE } },
  },
  images: ['public/icon.svg'],
});
