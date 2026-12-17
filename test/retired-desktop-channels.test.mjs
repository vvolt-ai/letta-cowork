import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const read = (name) => readFileSync(new URL('../' + name, import.meta.url), 'utf8');
const retired = [
  'slackBridge',
  'discordBridge',
  'telegramBridge',
  'whatsappBridge',
  'channelBridgeManager',
  'channelConfig',
  'lettaResponder',
  'attachmentUploads',
];

test('all local channel bridge sources and handlers are retired, including their timers and config loader', () => {
  for (const name of retired) {
    assert.equal(
      existsSync(new URL('../src/electron/bridges/' + name + '.ts', import.meta.url)),
      false,
      name,
    );
    assert.ok(read('scripts/prune-retired-runtime.mjs').includes("'bridges/" + name + "'"));
  }
  assert.equal(
    existsSync(new URL('../src/electron/ipc/handlers/channel-handlers.ts', import.meta.url)),
    false,
  );
  for (const file of [
    'src/electron/main/index.ts',
    'src/electron/ipc/index.ts',
    'src/electron/preload.cts',
    'src/ui/vite-env.d.ts',
  ]) {
    assert.doesNotMatch(
      read(file),
      /initializeBridges|registerChannelHandlers|ChannelBridgesConfig|(?:get|start|stop)(?:Slack|Discord|Telegram|WhatsApp)Bridge|(?:get|start|stop)-(?:slack|discord|telegram|whatsapp)-bridge|channel-handlers\.js/,
    );
    assert.doesNotMatch(read(file), /\.letta-cowork\.channels\.json/);
  }
});

test('channel-only packages are removed but shared QR and networking support remain', () => {
  const pkg = JSON.parse(read('package.json'));
  for (const name of [
    '@slack/bolt',
    '@whiskeysockets/baileys',
    'discord.js',
    'pino',
    'qrcode-terminal',
  ]) {
    assert.equal(pkg.dependencies[name], undefined, name);
  }
  assert.ok(!pkg.trustedDependencies.includes('@whiskeysockets/baileys'));
  assert.doesNotMatch(
    read('bun.lock'),
    /"(?:@slack\/|@whiskeysockets\/baileys|discord\.js)[^\"]*":/,
  );
  assert.ok(pkg.dependencies.qrcode);
  assert.ok(pkg.dependencies.ws);
  // Native controls and the remote runner import ws directly; its declarations
  // must not depend on Discord's removed transitive @types/ws dependency.
  assert.equal(pkg.devDependencies['@types/ws'], '8.18.2');
});

test('Vera-managed channel creation and provider options are not removed', () => {
  assert.match(read('src/electron/ipc/handlers/api-handlers.ts'), /api\.createChannel\(data\)/);
  const types = read('src/ui/features/channels/components/types.ts');
  for (const provider of ['whatsapp', 'telegram', 'discord', 'slack'])
    assert.ok(types.includes("id: '" + provider + "'"), provider);
  assert.match(read('src/ui/features/channels/components/CreateChannelModal.tsx'), /from 'qrcode'/);
});
