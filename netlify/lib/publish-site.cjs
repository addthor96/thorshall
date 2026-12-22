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

// Use a relative walk for both the checkout and any retained output.
// Never follow a symlink from a deploy directory to another directory.
function walk(base, folder, source, visit) {
  for (const entry of fs.readdirSync(path.join(base, folder), {withFileTypes:true})) {
    const file = folder ? folder + '/' + entry.name : entry.name;
    if (entry.isDirectory()) {
      if (!source || folder || publicFolders.has(file)) walk(base, file, source, visit);
    } else if (!source || isPublic(file)) {
      if (!entry.isFile()) throw Error('Use a clean dist directory for publishing.');
      visit(file);
    }
  }
}

function stage(root, output, tracked) {
  // Netlify can add files during setup. Only publish repository files.
  const files = new Set();
  walk(root, '', true, file => {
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
  if (fs.existsSync(output)) {
    if (!fs.lstatSync(output).isDirectory()) throw Error('Use a clean dist directory for publishing.');
    walk(output, '', false, file => {
      if (files.has(file)) return;
      if (retired.has(file) && path.resolve(output) === path.resolve(root, 'dist')) {
        fs.unlinkSync(path.join(output,file));
        return;
      }
      throw Error('Use a clean dist directory for publishing.');
    });
  }
  for (const file of files) {
    const dest = path.join(output,file);
    fs.mkdirSync(path.dirname(dest), {recursive:true});
    fs.copyFileSync(path.join(root,file),dest);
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
