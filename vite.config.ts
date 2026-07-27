import { defineConfig, type Plugin } from 'vite';
import { resolve } from 'path';
import { createReadStream } from 'fs';

// laz-perf's Emscripten glue code (used by copc.js to decode LAZ chunks)
// fetches its .wasm binary from '/laz-perf.wasm' (relative to the page,
// not the module), which doesn't exist under any served root either.
function serveLazPerfWasm(): Plugin {
  const wasmPath = resolve(__dirname, 'node_modules/laz-perf/lib/web/laz-perf.wasm');

  return {
    name: 'serve-laz-perf-wasm',
    configureServer(server) {
      server.middlewares.use('/laz-perf.wasm', (_req, res) => {
        res.writeHead(200, { 'Content-Type': 'application/wasm' });
        createReadStream(wasmPath).pipe(res);
      });
    }
  };
}

export default defineConfig({
  root: './demo',
  publicDir: '../public',
  plugins: [serveLazPerfWasm()],
  server: {
    port: 5173,
    open: '/autzen.html',
    headers: {
      // Enable HTTP Range Request support for COPC streaming
      'Accept-Ranges': 'bytes'
    },
    fs: {
      // Allow serving files from parent directories
      allow: ['..']
    }
    // OR open the default browser with a specific page
    // port: 3000,
    // open: true
  },
  resolve: {
    alias: {
      '@': resolve(__dirname, './src'),
      // See demo/cesium-shim.js: avoid bundling a second copy of Cesium
      // alongside the CDN-loaded one the demo pages use.
      cesium: resolve(__dirname, 'demo/cesium-shim.js')
    }
  },
  build: {
    outDir: '../dist-demo',
    emptyOutDir: true
  }
});
