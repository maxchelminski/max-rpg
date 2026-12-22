import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    port: 5173,
    strictPort: true,
    fs: {
      strict: false,
      allow: ['.', 'e:/~Projects/max-rpg', 'E:/~Projects/max-rpg'],
    },
  },
  build: {
    target: 'es2022',
  },
});
