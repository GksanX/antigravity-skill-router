// Bundle the panel UI into a single self-contained dist/app.html (MCP Apps need
// one HTML document with inline scripts). Writes only when the output changes.
// Set SKILL_ROUTER_BUILD_DIR to a folder whose node_modules holds the dev
// dependencies if you keep them outside the repo (for example on a tmpfs).
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const depsDir = process.env.SKILL_ROUTER_BUILD_DIR ? path.resolve(process.env.SKILL_ROUTER_BUILD_DIR) : root;
const require = createRequire(path.join(depsDir, 'package.json'));
const esbuild = require('esbuild');
const pluginMeta = JSON.parse(fs.readFileSync(path.join(root, 'plugin.json'), 'utf8'));

const out = await esbuild.build({
  entryPoints: [path.join(root, 'app', 'app.ts')],
  bundle: true,
  format: 'esm',
  target: 'es2022',
  minify: true,
  legalComments: 'none',
  write: false,
  define: {__APP_VERSION__: JSON.stringify(pluginMeta.version || '0.3.0')},
  nodePaths: [path.join(depsDir, 'node_modules')],
  logLevel: 'warning',
});
const js = out.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const tpl = fs.readFileSync(path.join(root, 'app', 'app.html'), 'utf8');
const html = tpl.replace('/*APP_JS*/', () => js);
const target = path.join(root, 'dist', 'app.html');
fs.mkdirSync(path.dirname(target), {recursive: true});
const old = fs.existsSync(target) ? fs.readFileSync(target, 'utf8') : '';
if (html !== old) {
  fs.writeFileSync(target, html);
  console.log(`built ${path.relative(root, target)} (${Math.round(html.length / 1024)} KB)`);
} else {
  console.log('dist/app.html unchanged');
}
