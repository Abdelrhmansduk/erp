import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * Standalone build for the hospitality tablet app (cafe.kas-erp.com).
 * Produces dist-hospitality/ with index.html so the Cloudflare assets worker can
 * serve it as a single-page app without shipping the full ERP bundle.
 *
 *   npm run hospitality:dev     -> http://localhost:5190/hospitality.html
 *   npm run hospitality:build   -> dist-hospitality/
 *   npm run hospitality:deploy  -> Cloudflare (cloudflare/hospitality/wrangler.jsonc)
 */
const renameEntryToIndex = (): Plugin => ({
  name: 'hospitality-entry-as-index',
  enforce: 'post',
  generateBundle(_options, bundle) {
    const entry = bundle['hospitality.html'];
    if (entry) {
      entry.fileName = 'index.html';
    }
  },
});

const hospitalityDevApi = (): Plugin => ({
  name: 'hospitality-dev-api',
  configureServer(server) {
    server.middlewares.use(async (req, res, next) => {
      if (req.url && (req.url === '/sw.js' || req.url.startsWith('/sw.js?'))) {
        const swFile = path.resolve(process.cwd(), 'public', 'hospitality', 'sw.js');
        if (fs.existsSync(swFile)) {
          res.statusCode = 200;
          res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
          res.setHeader('Service-Worker-Allowed', '/');
          res.setHeader('Cache-Control', 'no-cache');
          res.end(fs.readFileSync(swFile, 'utf8'));
          return;
        }
      }
      if (req.url && (req.url.startsWith('/api/hospitality-device') || req.url.startsWith('/api/hospitality-admin'))) {
        // @ts-expect-error - Pure ESM Node dev middleware
        const { handleHospitalityHttpRequest } = await import('./src/services/hospitalityGatewayServer.mjs');
        await handleHospitalityHttpRequest(req, res);
        return;
      }
      next();
    });
  },
});

const copyHospitalityPublicAssets = (): Plugin => ({
  name: 'copy-hospitality-public-assets',
  closeBundle() {
    const srcDir = path.resolve(process.cwd(), 'public', 'hospitality');
    const dstDir = path.resolve(process.cwd(), 'dist-hospitality', 'hospitality');
    if (fs.existsSync(srcDir)) {
      fs.cpSync(srcDir, dstDir, { recursive: true });
    }
    const swSrc = path.resolve(process.cwd(), 'public', 'hospitality', 'sw.js');
    const swDst = path.resolve(process.cwd(), 'dist-hospitality', 'sw.js');
    if (fs.existsSync(swSrc)) {
      fs.copyFileSync(swSrc, swDst);
    }
  },
});

export default defineConfig(({ mode }) => {
  const serverEnv = loadEnv(mode, process.cwd(), '');
  for (const [k, v] of Object.entries(serverEnv)) {
    if ((k.startsWith('SUPABASE_') || k === 'VITE_SUPABASE_URL') && process.env[k] === undefined) {
      process.env[k] = v;
    }
  }
  return {
  base: '/',
  plugins: [react(), hospitalityDevApi(), renameEntryToIndex(), copyHospitalityPublicAssets()],
  publicDir: false,
  resolve: {
    dedupe: ['react', 'react-dom', 'react/jsx-runtime'],
  },
  server: {
    port: 5190,
    strictPort: false,
    host: '0.0.0.0',
    open: process.env.BROWSER !== 'none' ? '/hospitality.html' : false,
  },
  build: {
    outDir: 'dist-hospitality',
    emptyOutDir: true,
    rollupOptions: {
      input: { hospitality: 'hospitality.html' },
      output: {
        manualChunks: id => {
          if (id.includes('node_modules/@supabase')) return 'vendor-supabase';
          if (id.includes('node_modules/react') || id.includes('node_modules/scheduler')) return 'vendor-react';
          return undefined;
        },
      },
    },
  },
  };
});
