import { pathToFileURL } from 'node:url';

// Keep Letta's own CLI, OAuth and signal handling. This wrapper only gives the
// child private file defaults and makes it stop if its Cowork parent disappears.
if (process.platform !== 'win32') process.umask(0o077);
if (process.connected) process.once('disconnect', () => {
  // On Windows an OS SIGTERM is a forcible kill. Invoke the pinned CLI's
  // in-process signal handler so it can close its socket and flush settings.
  if (!process.emit('SIGTERM', 'SIGTERM')) process.exit(0);
});
process.argv.splice(1, 1);
const cli = process.argv[1];
if (!cli) process.exit(1);
void import(pathToFileURL(cli).href).catch(() => process.exit(1));
