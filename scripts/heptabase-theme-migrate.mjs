/**
 * One-off Tailwind class migration: dark slate UI → Heptabase-like warm light UI.
 * Run: node scripts/heptabase-theme-migrate.mjs
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const srcRoot = path.join(__dirname, '..', 'src');

const REPLACEMENTS = [
  ['ring-offset-slate-900', 'ring-offset-stone-50'],
  ['bg-slate-950', 'bg-stone-50'],
  ['hover:border-slate-600', 'hover:border-stone-300'],
  ['focus:border-slate-600', 'focus:border-stone-400'],
  ['border-slate-800', 'border-stone-200'],
  ['border-slate-700/50', 'border-stone-200/60'],
  ['border-slate-700', 'border-stone-200'],
  ['border-slate-600', 'border-stone-300'],
  ['bg-slate-900/60', 'bg-white/90'],
  ['bg-slate-900/50', 'bg-white/85'],
  ['bg-slate-900', 'bg-white'],
  ['bg-slate-800/60', 'bg-stone-50/95'],
  ['bg-slate-800/50', 'bg-stone-100/90'],
  ['bg-slate-800/40', 'bg-stone-100/80'],
  ['bg-slate-800', 'bg-stone-100'],
  ['hover:bg-slate-800', 'hover:bg-stone-100'],
  ['hover:bg-slate-700', 'hover:bg-stone-200'],
  ['text-slate-100', 'text-stone-800'],
  ['text-slate-200', 'text-stone-700'],
  ['text-slate-300', 'text-stone-700'],
  ['text-slate-400', 'text-stone-500'],
  ['text-slate-500', 'text-stone-500'],
  ['text-slate-600', 'text-stone-600'],
  ['text-slate-700', 'text-stone-600'],
  ['text-slate-800', 'text-stone-700'],
  ['bg-black/80', 'bg-stone-900/35'],
  ['bg-black/75', 'bg-stone-900/35'],
];

function walk(dir) {
  const out = [];
  for (const f of fs.readdirSync(dir)) {
    const p = path.join(dir, f);
    const st = fs.statSync(p);
    if (st.isDirectory()) out.push(...walk(p));
    else if (/\.(jsx|js)$/.test(f)) out.push(p);
  }
  return out;
}

let total = 0;
for (const file of walk(srcRoot)) {
  let s = fs.readFileSync(file, 'utf8');
  const before = s;
  for (const [a, b] of REPLACEMENTS) {
    s = s.split(a).join(b);
  }
  if (s !== before) {
    fs.writeFileSync(file, s);
    total++;
  }
}
console.log(`Updated ${total} files.`);
