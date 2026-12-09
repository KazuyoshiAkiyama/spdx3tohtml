import vue from '@vitejs/plugin-vue';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';

export default defineConfig(({ command }) => {
  const plugins = [vue()];
  const define = {
    'process.env.NODE_ENV': JSON.stringify(command === 'serve' ? 'development' : 'production'),
  };
  if (command === 'serve') {
    return {
      plugins,
      define,
      server: { host: '127.0.0.1' },
    };
  }
  return {
    plugins,
    define,
    build: {
      target: 'es2022',
      outDir: 'dist',
      emptyOutDir: true,
      sourcemap: false,
      cssCodeSplit: false,
      modulePreload: false,
      lib: {
        entry: resolve('src/app/main.ts'),
        name: 'Spdx3ToHtmlApp',
        formats: ['iife'],
        fileName: () => 'app.js',
        cssFileName: 'app',
      },
      rollupOptions: {
        external: () => false,
        output: {
          assetFileNames: 'app.css',
        },
      },
    },
  };
});
