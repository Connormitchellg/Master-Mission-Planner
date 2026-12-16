import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

/* `vite build` = desktop app and planner server (dist/).
   `vite build --mode standalone` = one self-contained HTML file that runs from file:// (dist-standalone/). */
export default defineConfig(({ mode }) => {
  const standalone = mode === 'standalone';
  return {
    root: 'client',
    define: { __STANDALONE__: JSON.stringify(standalone) },
    plugins: standalone ? [viteSingleFile()] : [],
    build: standalone
      ? { outDir: '../dist-standalone', emptyOutDir: true, chunkSizeWarningLimit: 4000, assetsInlineLimit: 1e8 }
      : { outDir: '../dist', emptyOutDir: true, chunkSizeWarningLimit: 1500 },
    server: { port: 5173, proxy: { '/api': 'http://127.0.0.1:5178' } },
    test: { root: '.', include: ['tests/**/*.test.ts'] },
  } as any;
});
