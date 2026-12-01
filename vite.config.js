import { defineConfig } from 'vite';

// base relatif './' : indispensable pour Capacitor (chargement en file://)
// et pour un déploiement GitHub Pages dans un sous-dossier.
export default defineConfig({
  base: './',
  build: {
    target: 'es2020',
    assetsInlineLimit: 0,
  },
});
