// Bundles the game into dist/.
//
//   node tools/build.mjs            production build
//   node tools/build.mjs --serve    rebuild on change and serve dist/ on http://localhost:5173
//
// dist/index.html     the standalone site (deploy the whole dist/ folder to any static host)
// dist/artifact.html  the same page as a bare fragment, for hosts that supply their own <html> shell

import esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const DIST = path.join(ROOT, 'dist');
const serve = process.argv.includes('--serve');

function writePages() {
  const css = fs.readFileSync(path.join(ROOT, 'src/style.css'), 'utf8');
  const page = fs.readFileSync(path.join(ROOT, 'src/page.html'), 'utf8').replace('/*__CSS__*/', () => css);
  fs.mkdirSync(path.join(DIST, 'data'), { recursive: true });
  fs.writeFileSync(path.join(DIST, 'artifact.html'), page);
  const headEnd = page.indexOf('<!--body-->');
  const head = page.slice(0, headEnd), body = page.slice(headEnd);
  fs.writeFileSync(path.join(DIST, 'index.html'),
    `<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n` +
    `<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover">\n` +
    `<meta name="description" content="A walkable, stylised 1:1 Harvard campus in your browser. Unofficial student project.">\n` +
    `<meta property="og:title" content="Harvard Simulator">\n<meta property="og:type" content="website">\n` +
    `<meta property="og:description" content="The whole campus, walkable, in your browser.">\n` +
    `<meta name="theme-color" content="#1a0d0f">\n` +
    `<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='7' fill='%23a51c30'/%3E%3Cpath d='M9 8h4v6h6V8h4v16h-4v-6h-6v6H9z' fill='%23f6efe4'/%3E%3C/svg%3E">\n` +
    `<style>html,body{height:100%;margin:0}</style>\n${head}</head>\n<body>\n${body}\n</body>\n</html>\n`);
  fs.copyFileSync(path.join(ROOT, 'data/world.json'), path.join(DIST, 'data/world.json'));
}

const options = {
  entryPoints: [path.join(ROOT, 'src/main.js')],
  bundle: true,
  format: 'esm',
  target: 'es2020',
  define: { __CAMPUS_SERVER__: JSON.stringify(process.env.CAMPUS_SERVER || '') },
  outfile: path.join(DIST, 'assets/app.js'),
  minify: !serve,
  sourcemap: serve,
  logLevel: 'info',
  plugins: [{ name: 'pages', setup(b) { b.onEnd(() => { try { writePages(); } catch (e) { console.error(e.message); } }); } }],
};

if (serve) {
  const ctx = await esbuild.context(options);
  await ctx.watch();
  for (const f of ['src/style.css', 'src/page.html']) fs.watchFile(path.join(ROOT, f), { interval: 300 }, () => writePages());
  const { port } = await ctx.serve({ servedir: DIST, port: 5173 });
  console.log(`serving http://localhost:${port}`);
} else {
  await esbuild.build(options);
  const size = (f) => `${(fs.statSync(path.join(DIST, f)).size / 1024).toFixed(0)} KB`;
  console.log(`app.js ${size('assets/app.js')}, world.json ${size('data/world.json')}`);
}
