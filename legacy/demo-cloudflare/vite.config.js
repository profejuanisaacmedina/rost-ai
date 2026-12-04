import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { cloudflare } from '@cloudflare/vite-plugin';

export default defineConfig({
  plugins: [react(), cloudflare()],
  // Permite probar desde el celular con un túnel HTTPS de Cloudflare (cloudflared)
  server: { allowedHosts: ['.trycloudflare.com'] },
  build: { chunkSizeWarningLimit: 4000 },
});
