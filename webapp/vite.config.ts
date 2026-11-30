import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// In dev the Mini App proxies /api, /media and the /ws/ WebSocket to the local Django backend.
const API_TARGET = process.env.LOGISTIKA_API_URL || 'http://127.0.0.1:18083';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    host: true,
    // HTTPS tunnels used to open the dev server inside Telegram.
    allowedHosts: ['.trycloudflare.com', '.ngrok-free.app', '.ngrok.app'],
    proxy: {
      '/api': { target: API_TARGET, changeOrigin: true },
      '/media': { target: API_TARGET, changeOrigin: true },
      // Chat WebSocket (same path as the mobile app): wss://<page host>/ws/chat/<id>/?ticket=...
      '/ws/': { target: API_TARGET, changeOrigin: true, ws: true },
    },
  },
});
