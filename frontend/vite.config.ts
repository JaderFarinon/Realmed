import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

const docsProxy={ '/docs':{target:process.env.REALMED_DOCS_API_URL||'http://127.0.0.1:3005',changeOrigin:false} }

export default defineConfig({
  plugins: [vue()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: { host: '0.0.0.0', port: 5177,proxy:docsProxy },
  preview:{proxy:docsProxy},
})
