// Synthetic renderer IPC only. Never invokes the installed Codex or live APIs.
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { CodexWorkerPanel } from '../../src/ui/features/settings/components/CodexWorkerPanel';
import '../../src/ui/index.css';
let actor = 'actor-A',
  hold = false;
const pending: Array<() => void> = [],
  calls: unknown[] = [];
const settings = () => ({
  enabled: false,
  executablePath: '/fixture/volta/bin/codex',
  codexHome: `/fixture/${actor}/.codex`,
  voltaHome: '/fixture/volta',
  acknowledgeFullAccess: false,
});
Object.assign(window, {
  electron: {
    getCodexWorker: async () => ({ scope: actor, settings: settings() }),
    saveCodexWorker: async (scope: string, value: unknown) => {
      if (scope !== actor) throw Error('CODEX_ACCOUNT_CHANGED');
      calls.push({ kind: 'save', scope, settings: value });
      return { scope, settings: value };
    },
    probeCodexWorker: async (scope: string, value: unknown) => {
      calls.push({ kind: 'probe', scope, settings: value });
      if (hold) await new Promise<void>((resolve) => pending.push(resolve));
      return { available: true, version: '0.178.0', authenticated: true, method: 'chatgpt' };
    },
  },
  codexFixture: {
    calls,
    hold: () => {
      hold = true;
    },
    finish: () => {
      hold = false;
      pending.splice(0).forEach((done) => done());
    },
  },
});
function Fixture() {
  const [scope, setScope] = useState(actor);
  return (
    <main className='mx-auto max-w-3xl p-5'>
      <button
        onClick={() => {
          actor = 'actor-B';
          setScope(actor);
        }}
      >
        Switch account fixture
      </button>
      <h1 className='my-4 text-xl'>Codex worker</h1>
      <CodexWorkerPanel key={scope} />
    </main>
  );
}
createRoot(document.getElementById('root')!).render(<Fixture />);
