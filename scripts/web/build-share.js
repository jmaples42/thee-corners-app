/**
 * Builds the pages people land on from a shared Taste. Maker. result (corners.thefanlab.com/taste/p/<persona>),
 * one per persona in src/utils/persona.ts, so the names and descriptions can't drift from the app's.
 *
 *   node scripts/web/build-share.js ~/code/corners/taste [--no-images]
 *
 * Writes, for every persona, into <folder>/p/:
 *   <id>.html   the page (share-page.template.html with the persona filled in; the sender's name, top genres
 *               and so on are read from the link by the page itself)
 *   <id>.png    the 1200x630 picture a message or post shows for the link (share-og.template.html, drawn by
 *               headless Chrome; skip with --no-images)
 *
 * Run it again when a persona's name or description changes, then commit the output in the site repo.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execSync, spawnSync } = require('child_process');

const root = path.join(__dirname, '..', '..');
const args = process.argv.slice(2);
const noImages = args.includes('--no-images');
const target = args.find(a => !a.startsWith('--'));
if (!target) { console.error('usage: node scripts/web/build-share.js <taste folder> [--no-images]'); process.exit(1); }
const outDir = path.join(path.resolve(target.replace(/^~/, os.homedir())), 'p');
fs.mkdirSync(outDir, { recursive: true });

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'taste-share-'));
execSync(`npx tsc src/utils/persona.ts --outDir ${tmp} --module commonjs --target es2019 --skipLibCheck`, { cwd: root, stdio: 'pipe' });
const { ALL_PERSONAS } = require(path.join(tmp, 'persona.js'));

const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const fill = (tpl, vars) => tpl.replace(/\{\{(\w+)\}\}/g, (_, k) => vars[k]);
const page = fs.readFileSync(path.join(__dirname, 'share-page.template.html'), 'utf8');
const og = fs.readFileSync(path.join(__dirname, 'share-og.template.html'), 'utf8');
const lockup = path.resolve(outDir, '..', '..', 'brand', 'lockup-light.svg');
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
if (!noImages && !fs.existsSync(chrome)) { console.error('Google Chrome not found; use --no-images'); process.exit(1); }
if (!noImages && !fs.existsSync(lockup)) { console.error(`Expected the site's lockup at ${lockup}`); process.exit(1); }

for (const p of ALL_PERSONAS) {
  const vars = { ID: p.id, NAME: esc(p.name), PITCH: esc(p.pitch) };
  fs.writeFileSync(path.join(outDir, `${p.id}.html`), fill(page, vars));
  if (noImages) continue;
  const html = path.join(tmp, `${p.id}.html`);
  fs.writeFileSync(html, fill(og, { ...vars, LOCKUP: 'file://' + lockup }));
  const r = spawnSync(chrome, [
    '--headless=new', '--disable-gpu', '--hide-scrollbars', '--window-size=1200,630', '--virtual-time-budget=10000',
    `--screenshot=${path.join(outDir, p.id + '.png')}`, 'file://' + html,
  ], { stdio: 'pipe' });
  if (r.status !== 0) { console.error(`Chrome failed for ${p.id}`); process.exit(1); }
}
console.log(`${ALL_PERSONAS.length} personas -> ${outDir}`);
