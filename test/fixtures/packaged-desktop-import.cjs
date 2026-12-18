// Import from the actual ASAR, not the working checkout or its dependency tree.
const { app } = require('electron');
const { readFileSync, realpathSync } = require('node:fs');
const { registerHooks } = require('node:module');
const { join } = require('node:path');
const { pathToFileURL } = require('node:url');

const [profile, archivePath] = process.argv.slice(2);
if (!profile || !archivePath) throw new Error('Explicit isolated profile and ASAR required');
const archive = realpathSync(archivePath);
const root = pathToFileURL(archive).href;
const insideBundle = (url) => url?.startsWith(`${root}/`) || url?.startsWith(`${root}.unpacked/`);
// A bundle built under the checkout must not pick up missing dependencies
// from ancestor node_modules. Built-ins and Electron's own modules still resolve.
registerHooks({
  resolve(specifier, context, next) {
    const resolved = next(specifier, context);
    if (insideBundle(context.parentURL) && resolved.url.startsWith('file:') && !insideBundle(resolved.url)) {
      throw new Error(`Packaged import resolved outside the bundle: ${specifier}`);
    }
    return resolved;
  },
});
for (const name of ['home', 'appData', 'userData', 'sessionData']) app.setPath(name, profile);
app.disableHardwareAcceleration();
void app.whenReady().then(async () => {
  const pkg = JSON.parse(readFileSync(join(archive, 'package.json'), 'utf8'));
  if (pkg.main !== 'dist-electron/main/bootstrap.js') throw Error('Unexpected packaged startup entry');
  const desktop = await import(pathToFileURL(join(archive, 'dist-electron/main/index.js')).href);
  if (typeof desktop.initializeDesktop !== 'function') throw Error('Missing desktop service entry');
  console.log('COWORK_PACKAGED_IMPORT_OK');
  app.exit(0);
}).catch((error) => {
  console.error(error.stack ?? error.message);
  app.exit(1);
});
