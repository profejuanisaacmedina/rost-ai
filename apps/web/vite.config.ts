import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    // Permite probar desde el celular con un túnel HTTPS (cloudflared)
    allowedHosts: ['.trycloudflare.com'],
    proxy: { '/api': { target: process.env.API_URL || 'http://127.0.0.1:8787', changeOrigin: false } },
  },
  build: { chunkSizeWarningLimit: 4000 },
});
