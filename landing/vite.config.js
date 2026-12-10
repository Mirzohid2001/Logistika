import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const projectRoot = fileURLToPath(new URL('.', import.meta.url));

export default defineConfig({
  build: {
    rollupOptions: {
      input: {
        main: `${projectRoot}index.html`,
        video: `${projectRoot}video/index.html`,
        privacy: `${projectRoot}privacy/index.html`,
        support: `${projectRoot}support/index.html`,
      },
    },
  },
});
