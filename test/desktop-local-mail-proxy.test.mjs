import assert from 'node:assert/strict';
import { once } from 'node:events';
import { registerHooks } from 'node:module';
import test from 'node:test';

test('desktop HTTP server exposes the OAuth callback but no agent mailbox proxy', async () => {
  // Exercise the actual router and capabilities without Electron IPC or live integrations.
  const stubs = new Map([
    ['./oauth-handler.js', 'oauthCallbackHandler'],
    ['./letta-handlers.js', 'lettaConversationHandler lettaMessagesHandler lettaAgentHandler'],
    ['./respond-handler.js', 'lettaRespondHandler'],
    ['./neo4j-handlers.js', 'neo4jRunQueryHandler neo4jRunReadQueryHandler neo4jExplainHandler'],
  ]);
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      if (context.parentURL?.includes('/dist-electron/emails/express/')) {
        if (specifier === '../helper.js')
          return { url: 'data:text/javascript,export const OAUTH_PORT=4321', shortCircuit: true };
        const names = stubs.get(specifier);
        if (names) {
          const code = names.split(' ').map(name => `export const ${name} = (_, res) => res.sendStatus(204);`).join('\n');
          return { url: `data:text/javascript,${encodeURIComponent(code)}`, shortCircuit: true };
        }
      }
      return next(specifier, context);
    },
  });
  let createExpressServer;
  try {
    ({ createExpressServer } = await import('../dist-electron/emails/express/server.js'));
  } finally {
    hooks.deregister();
  }
  const removed = [
    ['GET', '/fetchAccount'], ['GET', '/fetchFolders'], ['GET', '/fetchEmails'],
    ['GET', '/fetchEmailById'], ['GET', '/searchEmails'], ['GET', '/downloadAttachment'],
    ['GET', '/uploadToAgent'], ['GET', '/processedEmails'], ['POST', '/draftEmail'], ['POST', '/sendEmail'],
  ];
  const app = createExpressServer({});
  const registered = new Set(app.router.stack.map(layer => layer.route?.path));
  for (const [, path] of removed) assert.ok(!registered.has(path), `${path} must not be registered`);
  const server = app.listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    const origin = `http://127.0.0.1:${server.address().port}`;
    assert.equal((await fetch(`${origin}/callback`)).status, 204);
    const capabilities = await (await fetch(`${origin}/agent-capabilities`)).json();
    assert.match(capabilities.description, /Vera MCP.*Zoho/);
    assert.ok(capabilities.endpoints.some(({ path }) => path === '/neo4j/runReadQuery'));
    for (const [method, path] of removed) {
      assert.ok(!capabilities.endpoints.some(endpoint => endpoint.path === path));
      const response = await fetch(`${origin}${path}`, { method });
      assert.equal(response.status, 404, `${method} ${path} must not be routed`);
      await response.body?.cancel();
    }
  } finally {
    server.closeAllConnections();
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});
