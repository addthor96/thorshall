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
  let count = 0;
  function visit(folder) {
    for (const entry of fs.readdirSync(path.join(root, folder), {withFileTypes:true})) {
      const file = folder ? folder + '/' + entry.name : entry.name;
      if (entry.isDirectory() && (folder || publicFolders.has(file))) visit(file);
      if (!entry.isFile() || !isPublic(file)) continue;
      const dest = path.join(output, file);
      fs.mkdirSync(path.dirname(dest), {recursive:true});
      fs.copyFileSync(path.join(root, file), dest);
      count++;
    }
  }
  visit('');
  for (const file of [...publicRootFiles, 'index.html', '404.html', 'contact.html', 'join.html']) {
    if (!fs.statSync(path.join(output, file)).size) throw Error('Empty site file: ' + file);
  }
  return count;
}

if (require.main === module) {
  const root = path.resolve(__dirname, '../..');
  console.log('Prepared', stage(root, path.join(root, 'dist')), 'static files.');
}

module.exports = {isPublic, stage};
