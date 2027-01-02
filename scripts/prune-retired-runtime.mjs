// tsc does not remove old outputs. Prune only named retired runtime artifacts;
// never a user profile, source tree, or a path through a linked build directory.
import { lstat, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
const retiredModules = [
  'bridges/slackBridge',
  'bridges/discordBridge',
  'bridges/telegramBridge',
  'bridges/whatsappBridge',
  'bridges/channelBridgeManager',
  'bridges/channelConfig',
  'bridges/lettaResponder',
  'bridges/attachmentUploads',
  'ipc/handlers/channel-handlers',
  'ipc/handlers/session-handlers',
  'libs/runner/completion-recovery',
  'emails/emailServerClient',
  'emails/lettaProxy',
  'emails/pdfConverter',
  'emails/fetchEmails',
  'emails/fileManager',
  'emails/helper',
  'emails/types',
  'emails/zohoApi',
  'emails/express',
  'emails/express/capabilities',
  'emails/express/config',
  'emails/express/index',
  'emails/express/letta-handlers',
  'emails/express/neo4j-handlers',
  'emails/express/oauth-handler',
  'emails/express/respond-handler',
  'emails/express/server',
  'emails/express/types',
  'ipc/handlers/attachment-handlers',
  'ipc/handlers/email-handlers',
  'api/endpoints/email-binding',
  'emails/express/account-handlers',
  'emails/express/attachment-handlers',
  'emails/express/email-compose-handlers',
  'emails/express/email-handlers',
  'emails/express/processed-email-handlers',
  'emails/express/odoo-handlers',
  'services/client-tools/runners/fs',
  'services/client-tools/runners/odooMcp',
  'services/client-tools/runners/odooAttachment',
  'services/desktop-updates/windows-restart',
  'services/skill-sync/index',
  'services/memoryService',
  'services/memfs/memfsGit',
  'services/memfs/memory-push',
  'services/memfs/preCommitHook',
  'services/memfs/scoped-memory',
];
const artifacts = [
  ...retiredModules.flatMap((name) => [
    [name + '.js', name + '.ts'],
    [name + '.js.map', name + '.ts'],
  ]),
  ['libs/runner/ws', 'libs/runner/ws/session.ts'],
  ['services/agents/approval-recovery.js', 'services/agents/approval-recovery.ts'],
  ['services/agents/approval-recovery.js.map', 'services/agents/approval-recovery.ts'],
];
for (const [output, source] of artifacts) {
  try {
    await lstat(new URL('../src/electron/' + source, import.meta.url));
    throw Error('Refusing to prune runtime output while its source exists.');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  const parts = ('dist-electron/' + output).split('/');
  for (let n = 1; n <= parts.length; n++) {
    try {
      const stat = await lstat(new URL('../' + parts.slice(0, n).join('/'), import.meta.url));
      if (stat.isSymbolicLink() || (n < parts.length && !stat.isDirectory()))
        throw Error('Unsafe retired runtime output path.');
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
  await rm(fileURLToPath(new URL('../dist-electron/' + output, import.meta.url)), {
    recursive: true,
    force: true,
  });
}
