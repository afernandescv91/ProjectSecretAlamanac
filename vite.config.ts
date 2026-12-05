import { defineConfig } from 'vite';
import { viteStaticCopy } from 'vite-plugin-static-copy';

const cesium = 'node_modules/cesium/Build/Cesium';

// Relative base so the same build works on GitHub Pages (sub-path) and inside the Android WebView.
export default defineConfig({
  base: './',
  build: { chunkSizeWarningLimit: 6000 },
  plugins: [
    viteStaticCopy({
      targets: ['Workers', 'Assets', 'ThirdParty', 'Widgets'].map((d) => ({
        src: `${cesium}/${d}/**/*`,
        dest: 'cesium',
        rename: { stripBase: 4 }, // drop node_modules/cesium/Build/Cesium
      })),
    }),
  ],
});
