'use strict';
const fs = require('node:fs');
const path = require('node:path');
const esbuild = require('esbuild');
const root = path.resolve(__dirname, '..');
const build = esbuild.buildSync({
  stdin: { contents: "export {generateSecretKey,getPublicKey,finalizeEvent,verifyEvent,nip44} from 'nostr-tools';", resolveDir: root },
  bundle: true, format: 'esm', platform: 'browser', minify: true,
  outfile: path.join(root, 'vendor/nostr-crypto.mjs'), legalComments: 'eof', metafile: true,
});
const packages = new Set();
for (const input of Object.keys(build.metafile.inputs).filter(input => input.includes('node_modules/'))) {
  let dir = path.dirname(path.resolve(root, input));
  while (dir !== root && !fs.existsSync(path.join(dir, 'package.json'))) dir = path.dirname(dir);
  if (dir !== root) packages.add(dir);
}
fs.writeFileSync(path.join(root, 'vendor/NOSTR-CRYPTO-LICENSES.txt'), [...packages].sort().map(dir => {
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
  const license = ['LICENSE', 'LICENSE.txt', 'LICENSE.md'].find(file => fs.existsSync(path.join(dir, file)));
  return `${manifest.name} ${manifest.version} (${manifest.license})\n\n${fs.readFileSync(path.join(dir, license), 'utf8')}`;
}).join('\n\n---\n\n'));
