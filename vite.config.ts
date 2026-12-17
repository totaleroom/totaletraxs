import babel from '@rolldown/plugin-babel';
import tailwindcss from '@tailwindcss/vite';
import { tanstackStart } from '@tanstack/react-start/plugin/vite';
import react, { reactCompilerPreset } from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [
    tanstackStart(),
    tailwindcss(),
    react(),
    babel({ presets: [reactCompilerPreset()] }),
    {
      name: 'copy-unbundled-src-assets',
      apply: 'build',
      closeBundle(error?: Error): void {
        if (error) return;
        const distClientDir = path.resolve(import.meta.dirname, 'dist/client');
        const srcAssets = path.resolve(import.meta.dirname, 'src/assets');
        const distAssets = path.resolve(distClientDir, 'src/assets');
        if (fs.existsSync(distClientDir) && fs.existsSync(srcAssets)) {
          fs.cpSync(srcAssets, distAssets, { recursive: true, force: true });
        }
      },
    },
  ],
  resolve: {
    alias: {
      '@': import.meta.dirname,
    },
  },
  environments: {
    client: {
      build: {
        rolldownOptions: {
          output: {
            codeSplitting: {
              groups: [
                { name: 'vendor-xlsx', test: /node_modules[\\/]xlsx/ },
                { name: 'vendor-icons', test: /node_modules[\\/]lucide-react/ },
                { name: 'vendor-motion', test: /node_modules[\\/](motion|framer-motion)/ },
                { name: 'vendor-react', test: /node_modules[\\/](react-dom|react)[\\/]/ },
              ],
            },
          },
        },
      },
    },
  },
  build: {
    sourcemap: false,
  },
  server: {
    // Allow AI Studio preview / reverse-proxy dev hosts (dev-only; production runs Bun server.ts).
    allowedHosts: true,
    // Pre-transform core entry modules on dev boot so preview renders promptly after server restarts.
    warmup: {
      clientFiles: ['./src/routes/__root.tsx', './src/routes/index.tsx', './src/App.tsx'],
    },
    // HMR is disabled in AI Studio via DISABLE_HMR env var.
    // Do not modify—file watching is disabled to prevent flickering during agent edits.
    hmr: process.env.DISABLE_HMR !== 'true',
    // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
    watch: process.env.DISABLE_HMR === 'true' ? null : {},
  },
});
