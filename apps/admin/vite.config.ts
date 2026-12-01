import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
const apiTarget = process.env.OLPS_API_PROXY_URL || 'http://127.0.0.1:8787'
const host = process.env.ADMIN_HOST?.trim() || '127.0.0.1'

export default defineConfig({
  plugins: [vue()],
  server: {
    // API 的跨域响应由代理后的管理服务提供。
    cors: false,
    host,
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': apiTarget,
      '^/p(?:/|$)': apiTarget,
      '/preview-access': apiTarget,
    },
  },
  preview: {
    host,
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': apiTarget,
      '^/p(?:/|$)': apiTarget,
      '/preview-access': apiTarget,
    },
  },
})
