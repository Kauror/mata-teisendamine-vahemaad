// Builds docs/punktid-playable-mockup.html: one self-contained page (no
// network) with the real Punktid board and rules engine, for trying the
// board on a phone before a release.  node scripts/build-punktid-mockup.mjs
import { build } from 'esbuild';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const read = (file) => readFileSync(path.join(root, file), 'utf8');

const rootTokens = read('src/app/globals.css').split('\n').filter((line) => /^\s*--pk-/.test(line)).join('\n');
const rules = read('src/app/vanem/vanem.css').split('\n')
  .filter((line) => /^(\.pk-|@keyframes pk-|@media \(prefers-reduced-motion:reduce\)\{\.pk-)/.test(line)).join('\n');

const result = await build({
  entryPoints: [path.join(root, 'scripts/punktid-mockup/entry.tsx')],
  bundle: true,
  minify: true,
  write: false,
  format: 'iife',
  jsx: 'automatic',
  target: 'es2020',
  alias: { '@': path.join(root, 'src') },
  define: { 'process.env.NODE_ENV': '"production"' }
});
const script = result.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');

const html = `<!DOCTYPE html>
<html lang="et">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>Punktid – mängitav kavand</title>
<meta name="claude:search" content="A playable mock-up of a two-player dots encirclement game on a dark 45 by 45 graph-paper board. Both sides play in turn on one screen: tap a point for a preview dot, tap it again to place it, ring the other side's dots to capture them. Pan and pinch to zoom. Also known as Dots or Punktid.">
<style>
:root{--font-display:system-ui,-apple-system,"Segoe UI",sans-serif;
${rootTokens}
}
*{box-sizing:border-box}html,body{margin:0;background:#000;font-family:system-ui,-apple-system,"Segoe UI",sans-serif;overscroll-behavior:none}
button{font:inherit}
.pk-sheet-plain{border-color:var(--pk-panel-line)}
${rules}
</style>
</head>
<body><div id="root"></div><script>${script}</script></body>
</html>
`;
writeFileSync(path.join(root, 'docs/punktid-playable-mockup.html'), html);
console.log(`docs/punktid-playable-mockup.html ${Math.round(html.length / 1024)} KB`);
