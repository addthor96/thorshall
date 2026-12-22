'use strict';

// Keep the server bundle, private views, dependency files and tests out of
// the static site. Functions are still bundled by Netlify from their own directory.
const fs = require('node:fs');
const path = require('node:path');
const publicFolders = new Set(['assets', 'css', 'img', 'sounds', 'videos']);
const publicRootFiles = new Set(['_headers', '_redirects', 'robots.txt', 'sitemap.xml', 'site.webmanifest']);
// Keep these exact originals in the repository for recovery. The similarly
// named Netlify function and the current partner pages are independent.
const retired = new Set([
  'application-contact.js', 'site-nav.css', 'rainbet-stats.js',
  'img/infernal-diamond.webp', 'img/logo.webp', 'img/wins.mp4',
  'norse1.webp', 'norse2.webp', 'norse3.webp', 'norse4.webp',
  'norse5.webp', 'norse6.webp', 'norse7.webp',
  'thatsme.png', 'thatsme.webp', 'wisdom.webp',
  'sounds/big-win.ogg', 'sounds/bonus-popup.ogg', 'sounds/fs-hit.ogg',
  'sounds/hidden-bonus.ogg', 'sounds/reel-stop.ogg', 'sounds/thunder.ogg'
]);

function isPublic(file) {
  if (retired.has(file)) return false;
  const parts = file.split('/');
  if (parts.some(part => !part || part.startsWith('.'))) return false;
  if (parts.length === 1) {
    return publicRootFiles.has(file) || /^[0-9a-f]{32}\.txt$/i.test(file)
      || /\.(?:html|js|css|webp|png|ico)$/i.test(file);
  }
  return publicFolders.has(parts[0]) && /\.(?:js|css|png|webp|jpe?g|avif|svg|ogg|mp4|woff2?)$/i.test(file);
}

// Check actual asset paths, including the pages rendered by functions.
function verifyAssets(files, read) {
  const templates = ['netlify/lib/admin-page.js','netlify/lib/partner-dashboard-page.js',
    'netlify/views/hunts-admin.html','netlify/functions/gsc-dashboard.js'];
  const missing = new Set();
  for (const file of [...files, ...templates]) {
    if (!/\.(?:html|css|js)$/.test(file)) continue;
    const source = read(file);
    const check = value => {
      if (!value || !/\.(?:js|css|png|webp|jpe?g|ico|svg|ogg|mp4|avif|webmanifest|woff2?)(?:[?#]|$)/i.test(value)
          || /^(?:data:|blob:|#)|[{}$]/.test(value)) return;
      const url = new URL(value, 'https://thorshall.gg/' + file);
      if (url.origin !== 'https://thorshall.gg') return;
      const asset = decodeURIComponent(url.pathname.slice(1));
      if (!files.has(asset)) missing.add(file + ' -> ' + asset);
    };
    for (const [,url] of source.matchAll(/\b(?:src|href|poster|data-src)\s*=\s*["']([^"']{1,512})["']/gi)) check(url);
    for (const [,list] of source.matchAll(/\bsrcset\s*=\s*["']([^"']{1,2048})["']/gi)) {
      for (const item of list.split(',')) check(item.trim().split(/\s+/)[0]);
    }
    for (const [,url] of source.matchAll(/\b(?:url|import)\(\s*["']?([^'"\s)]+)["']?\s*\)/gi)) check(url);
  }
  if (missing.size) throw Error('Missing public assets:\n' + [...missing].join('\n'));
}

// Read the checkout only. Previous builds must never contribute files.
function walk(base, folder, visit) {
  for (const entry of fs.readdirSync(path.join(base, folder), {withFileTypes:true})) {
    const file = folder ? folder + '/' + entry.name : entry.name;
    if (entry.isDirectory()) {
      if (folder || publicFolders.has(file)) walk(base, file, visit);
    } else if (isPublic(file)) {
      if (!entry.isFile()) throw Error('Expected a regular site file: ' + file);
      visit(file);
    }
  }
}

function stage(root, output, tracked) {
  root = path.resolve(root);
  if (path.resolve(output) !== path.join(root, 'dist')) throw Error('Output must be the project dist directory.');
  output = path.join(root, 'dist');
  const existing = fs.lstatSync(output,{throwIfNoEntry:false});
  if (existing && !existing.isDirectory()) throw Error('Refusing to replace a linked or non-directory dist.');
  // Netlify can add files during setup. Only publish repository files.
  const files = new Set();
  walk(root, '', file => {
    if (!tracked || tracked.has(file)) files.add(file);
  });
  const required = new Set([...publicRootFiles, 'index.html', '404.html', 'contact.html', 'join.html']);
  if (tracked) for (const file of tracked) if (isPublic(file)) required.add(file);
  for (const file of required) {
    if (!files.has(file)) throw Error('Missing site file: ' + file);
  }
  for (const file of files) {
    if (!fs.statSync(path.join(root,file)).size) throw Error('Empty public file: ' + file);
  }
  verifyAssets(files, file => fs.readFileSync(path.join(root, file), 'utf8'));
  // Build alongside dist on the same filesystem. Keep the previous version
  // until the fresh tree is complete and can take its place.
  const scratch = fs.mkdtempSync(path.join(root,'.hall-stage-'));
  const next = path.join(scratch,'next');
  const previous = path.join(scratch,'previous');
  let preserveBackup = false;
  try {
    for (const file of files) {
      const dest = path.join(next,file);
      fs.mkdirSync(path.dirname(dest), {recursive:true});
      fs.copyFileSync(path.join(root,file),dest);
    }
    if (existing) fs.renameSync(output,previous);
    try {
      fs.renameSync(next,output);
    } catch (error) {
      if (existing) {
        preserveBackup = true;
        fs.renameSync(previous,output);
        preserveBackup = false;
      }
      throw error;
    }
  } finally {
    if (!preserveBackup) fs.rmSync(scratch,{recursive:true,force:true});
  }
  return files.size;
}

if (require.main === module) {
  const root = path.resolve(__dirname, '../..');
  const tracked = fs.existsSync(path.join(root,'.git'))
    ? new Set(require('node:child_process').execFileSync('git',['ls-files','-z'],{cwd:root,encoding:'utf8'}).split('\0').filter(Boolean))
    : undefined;
  console.log('Prepared', stage(root, path.join(root, 'dist'), tracked), 'static files.');
}

module.exports = {isPublic, stage, verifyAssets};
