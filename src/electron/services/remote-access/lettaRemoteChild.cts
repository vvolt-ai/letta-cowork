import { pathToFileURL } from 'node:url';

// Keep Letta's own CLI, OAuth and signal handling. This wrapper only gives the
// child private file defaults and makes it stop if its Cowork parent disappears.
process.umask(0o077);
if (process.connected) process.once('disconnect', () => process.kill(process.pid, 'SIGTERM'));
process.argv.splice(1, 1);
const cli = process.argv[1];
if (!cli) process.exit(1);
void import(pathToFileURL(cli).href).catch(() => process.exit(1));
