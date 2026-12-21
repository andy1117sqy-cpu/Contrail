// Build a distributable folder + zip with only the runtime files.  node tools/package.mjs [version]
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ver = process.argv[2] || '1.0';
const name = `Contrail-v${ver}`;
const OUT = path.join(ROOT, 'dist', name);
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

const copy = (rel) => {
  const src = path.join(ROOT, rel), dst = path.join(OUT, rel);
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.cpSync(src, dst, { recursive: true });
};
for (const f of ['game.html', 'showcase.html', 'serve.mjs', 'serve.ps1', 'Play Contrail.cmd', 'Play Contrail Showcase.cmd', 'README.md', 'src', 'vendor'])
  copy(f);
for (const f of fs.readdirSync(path.join(ROOT, 'models'))) if (/\.(glb|json)$/.test(f)) copy(path.join('models', f));
copy(path.join('maps', 'atlas.json'));
for (const m of fs.readdirSync(path.join(ROOT, 'maps'), { withFileTypes: true })) {
  if (!m.isDirectory()) continue;
  for (const f of ['height.bin', 'albedo.jpg', 'minimap.jpg', 'card.jpg', 'masks.png', 'meta.json']) {
    if (fs.existsSync(path.join(ROOT, 'maps', m.name, f))) copy(path.join('maps', m.name, f));
  }
}
for (const f of fs.readdirSync(path.join(ROOT, 'renders', 'hero'))) if (/_flight\.jpg$/.test(f)) copy(path.join('renders', 'hero', f));

// size report + zip
let bytes = 0, files = 0;
const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else { bytes += fs.statSync(p).size; files++; } } };
walk(OUT);
const zip = path.join(ROOT, 'dist', `${name}.zip`);
fs.rmSync(zip, { force: true });
execFileSync('powershell', ['-NoProfile', '-Command', `Compress-Archive -Path '${OUT}' -DestinationPath '${zip}' -CompressionLevel Optimal`], { stdio: 'inherit' });
console.log(`${name}: ${files} files, ${(bytes / 1048576).toFixed(1)} MB -> ${path.relative(ROOT, zip)} (${(fs.statSync(zip).size / 1048576).toFixed(1)} MB)`);
