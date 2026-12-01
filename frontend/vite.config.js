import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ mode }) => {
  // Loads all variables for this config file only. Only VITE_* ones reach the client bundle.
  const env = loadEnv(mode, import.meta.dirname, '');

  return {
    plugins: [react(), tailwindcss()],
    server: {
      port: 5173,
      strictPort: true,
      // Same-origin API calls in development: /api/* is forwarded to the Express server.
      proxy: {
        '/api': { target: env.DEV_API_PROXY_TARGET || 'http://localhost:5000' },
      },
    },
    preview: {
      port: 4173,
    },
    test: {
      environment: 'jsdom',
      include: ['src/**/*.test.{js,jsx}'],
      setupFiles: ['./src/test/setup.js'],
      css: false,
      // Many tests type whole forms; under `npm run check` (backend and frontend suites at once)
      // 5 s was sometimes too little, so a slow test failed although it was correct.
      testTimeout: 15_000,
    },
  };
});
