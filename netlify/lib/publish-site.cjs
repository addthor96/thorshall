'use strict';

// Keep the server bundle, private views, dependency files and tests out of
// the static site. Functions are still bundled by Netlify from their own directory.
const fs = require('node:fs');
const path = require('node:path');
const publicFolders = new Set(['assets', 'css', 'img', 'sounds', 'videos']);
const publicRootFiles = new Set(['_headers', '_redirects', 'robots.txt', 'sitemap.xml', 'site.webmanifest']);

function isPublic(file) {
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

function stage(root, output) {
  // Allow repeat builds without ever publishing stray files from an older output.
  if (fs.existsSync(output)) {
    for (const entry of fs.readdirSync(output, {recursive:true, withFileTypes:true})) {
      if (entry.isDirectory()) continue;
      const file = path.relative(output, path.join(entry.parentPath, entry.name)).split(path.sep).join('/');
      if (!entry.isFile() || !isPublic(file) || !fs.lstatSync(path.join(root, file), {throwIfNoEntry:false})?.isFile()) {
        throw Error('Use a clean dist directory for publishing.');
      }
    }
  }
  const files = new Set();
  function visit(folder) {
    for (const entry of fs.readdirSync(path.join(root, folder), {withFileTypes:true})) {
      const file = folder ? folder + '/' + entry.name : entry.name;
      if (entry.isDirectory() && (folder || publicFolders.has(file))) visit(file);
      if (!entry.isFile() || !isPublic(file)) continue;
      const dest = path.join(output, file);
      fs.mkdirSync(path.dirname(dest), {recursive:true});
      fs.copyFileSync(path.join(root, file), dest);
      if (!fs.statSync(dest).size) throw Error('Empty public file: ' + file);
      files.add(file);
    }
  }
  visit('');
  for (const file of [...publicRootFiles, 'index.html', '404.html', 'contact.html', 'join.html']) {
    if (!files.has(file)) throw Error('Missing site file: ' + file);
  }
  verifyAssets(files, file => fs.readFileSync(path.join(files.has(file) ? output : root, file), 'utf8'));
  return files.size;
}

if (require.main === module) {
  const root = path.resolve(__dirname, '../..');
  console.log('Prepared', stage(root, path.join(root, 'dist')), 'static files.');
}

module.exports = {isPublic, stage, verifyAssets};
