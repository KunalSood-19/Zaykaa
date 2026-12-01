import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';

const portals = ['customer', 'restaurant', 'delivery', 'admin'];

// Allow clean portal URLs during development while keeping three separate
// stylesheets (the portals were designed independently and share class names).
function cleanPortalUrls() {
  return {
    name: 'zaykaa-clean-portal-urls',
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        const [pathname, search = ''] = (req.url || '').split('?');
        const portal = portals.find(
          (name) => pathname === `/${name}` || pathname.startsWith(`/${name}/`)
        );
        if (portal && !pathname.includes('.')) {
          req.url = `/${portal}.html${search ? `?${search}` : ''}`;
        }
        next();
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), cleanPortalUrls()],
  // Reuse the original image/icon bundle; Vite copies it into dist on build.
  publicDir: resolve(import.meta.dirname, 'assets'),
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      input: {
        landing: resolve(import.meta.dirname, 'index.html'),
        customer: resolve(import.meta.dirname, 'customer.html'),
        restaurant: resolve(import.meta.dirname, 'restaurant.html'),
        delivery: resolve(import.meta.dirname, 'delivery.html'),
        admin: resolve(import.meta.dirname, 'admin.html'),
      },
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://127.0.0.1:3000',
    },
  },
});
