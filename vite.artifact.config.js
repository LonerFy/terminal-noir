import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// Build « tout-en-un » : un seul index.html avec JS, CSS et polices inlinés
// (data URIs). Idéal pour un artifact ou un partage de fichier unique.
export default defineConfig({
  base: './',
  plugins: [viteSingleFile()],
  build: {
    target: 'es2020',
    assetsInlineLimit: 100000000, // inline toutes les polices en base64
    cssCodeSplit: false,
    outDir: 'dist-single',
    reportCompressedSize: false,
  },
});
