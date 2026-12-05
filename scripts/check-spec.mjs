import fs from 'node:fs';
import path from 'node:path';

const REQUIRED_FILES = [
  'index.html',
  'styles.css',
  'manifest.json',
  'sw.js',
  'js/db.js',
  'js/state.js',
  'js/app.js',
  'scripts/generate-icons.mjs',
  'icons/icon-192.png',
  'icons/icon-512.png',
];

const APP_JS_FILES = ['js/db.js', 'js/state.js', 'js/app.js', 'sw.js'];
const APP_TEXT_FILES = ['index.html', 'styles.css', 'manifest.json', ...APP_JS_FILES];
const MAX_JS_LINES = 800;

const errors = [];

for (const rel of REQUIRED_FILES) {
  if (!fs.existsSync(rel)) errors.push(`Missing required file: ${rel}`);
}

let totalJsLines = 0;
const jsBreakdown = [];
for (const rel of APP_JS_FILES) {
  if (!fs.existsSync(rel)) continue;
  const lines = fs.readFileSync(rel, 'utf8').split(/\r?\n/).length;
  totalJsLines += lines;
  jsBreakdown.push(`${rel}=${lines}`);
}
if (totalJsLines > MAX_JS_LINES) {
  errors.push(`App JS line budget exceeded: ${totalJsLines} > ${MAX_JS_LINES} (${jsBreakdown.join(', ')})`);
}

for (const rel of APP_TEXT_FILES) {
  if (!fs.existsSync(rel)) continue;
  const text = fs.readFileSync(rel, 'utf8');
  if (/https?:\/\//i.test(text)) {
    errors.push(`External URL found in ${rel} (zero CDN/external links allowed)`);
  }
  if (/toISOString\s*\(\s*\)\s*\.slice\s*\(\s*0\s*,\s*10\s*\)/.test(text)) {
    errors.push(`Forbidden UTC date slice found in ${rel}`);
  }
}

if (fs.existsSync('index.html')) {
  const html = fs.readFileSync('index.html', 'utf8');
  for (const attr of [...html.matchAll(/(?:href|src)=["']([^"']+)["']/g)]) {
    const val = attr[1];
    if (val.startsWith('/') && !val.startsWith('//')) {
      errors.push(`Root-absolute path "${val}" in index.html; must be relative (./...)`);
    }
  }
}

if (fs.existsSync('manifest.json')) {
  try {
    const m = JSON.parse(fs.readFileSync('manifest.json', 'utf8'));
    if (m.name !== 'Personal OS') errors.push(`manifest.name must be "Personal OS", got "${m.name}"`);
    if (m.short_name !== 'PersonalOS') errors.push(`manifest.short_name must be "PersonalOS", got "${m.short_name}"`);
    if (m.start_url !== './?view=morning') errors.push(`manifest.start_url must be "./?view=morning", got "${m.start_url}"`);
    if (m.scope !== './') errors.push(`manifest.scope must be "./", got "${m.scope}"`);
    if (m.display !== 'standalone') errors.push(`manifest.display must be "standalone"`);
    if (m.background_color !== '#0f1115') errors.push(`manifest.background_color must be "#0f1115"`);
    if (m.theme_color !== '#0f1115') errors.push(`manifest.theme_color must be "#0f1115"`);
    const sizes = (m.icons || []).map((i) => `${i.sizes}:${i.purpose}:${i.src}`).join(',');
    if (!sizes.includes('192x192:any maskable:./icons/icon-192.png') || !sizes.includes('512x512:any maskable:./icons/icon-512.png')) {
      errors.push(`manifest.icons missing required 192/512 any maskable relative icons: ${sizes}`);
    }
  } catch (err) {
    errors.push(`Invalid manifest.json: ${err.message}`);
  }
}

const PNG_SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
for (const expectedSize of [192, 512]) {
  const p = path.join('icons', `icon-${expectedSize}.png`);
  if (!fs.existsSync(p)) continue;
  const buf = fs.readFileSync(p);
  if (buf.length < 24 || !buf.subarray(0, 8).equals(PNG_SIG)) {
    errors.push(`${p} is not a valid PNG`);
    continue;
  }
  const w = buf.readUInt32BE(16);
  const h = buf.readUInt32BE(20);
  if (w !== expectedSize || h !== expectedSize) {
    errors.push(`${p} dimensions are ${w}x${h}, expected ${expectedSize}x${expectedSize}`);
  }
}

if (errors.length) {
  console.error('SPEC CHECK FAILED:');
  for (const e of errors) console.error(` - ${e}`);
  process.exit(1);
}

console.log(`SPEC CHECK PASSED (JS lines: ${totalJsLines}/${MAX_JS_LINES}; ${jsBreakdown.join(', ')})`);
