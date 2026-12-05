import {ESLint} from 'eslint';
import {defineConfig} from 'vite';

export default defineConfig({
  // En desarrollo, /api se reenvía al servidor de PYROS (npm run server). Arráncalo con
  // PUBLIC_ORIGIN=http://127.0.0.1:5173 para que la comprobación de Origin (CSRF) acepte el origen de Vite.
  server: {proxy: {'/api': 'http://127.0.0.1:8787'}},
  plugins: [{
    name: 'pyros-lint-al-editar',
    apply: 'serve',
    async handleHotUpdate({file}) {
      if (!/[/\\]src[/\\].*\.[cm]?[jt]sx?$/.test(file)) return;
      const lint = new ESLint();
      const results = await lint.lintFiles(file);
      if (results.some(result => result.errorCount > 0)) {
        const formatter = await lint.loadFormatter('stylish');
        throw new Error(await formatter.format(results));
      }
    }
  }]
});
