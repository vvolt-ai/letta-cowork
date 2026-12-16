import { createRoot } from 'react-dom/client';
import { WorkerActivityPanel } from '../../src/ui/features/chat/components/WorkerActivityPanel';
import { visibleWorkerActivities } from '../../src/ui/features/chat/worker-activity';
import { useAppStore } from '../../src/ui/store/useAppStore';
import '../../src/ui/index.css';
for (const letter of ['A', 'B'])
  useAppStore.getState().handleServerEvent({
    type: 'session.status',
    payload: {
      sessionId: `conv-${letter}`,
      agentId: `agent-${letter}`,
      status: 'completed',
    },
  });
useAppStore.setState({ activeSessionId: 'conv-A' });
Object.assign(window, {
  workerFixture: {
    emit: (activity: any) =>
      useAppStore
        .getState()
        .handleServerEvent({
          type: 'worker.activity',
          payload: { sessionId: activity.conversationId, activity },
        }),
    parent: (id: string) => useAppStore.getState().sessions[id].status,
  },
});
function Fixture() {
  const active = useAppStore((state) => state.activeSessionId)!;
  const session = useAppStore((state) => state.sessions[active]);
  return (
    <main className='mx-auto max-w-3xl p-5'>
      <div className='flex gap-4'>
        {['A', 'B'].map((letter) => (
          <button
            key={letter}
            onClick={() => useAppStore.setState({ activeSessionId: `conv-${letter}` })}
          >
            Chat {letter}
          </button>
        ))}
      </div>
      <h1 className='mt-4 text-xl'>Worker activity</h1>
      <p data-testid='parent-state' className='my-3 text-sm'>
        Parent: {active} / {session.status}
      </p>
      <WorkerActivityPanel
        workers={visibleWorkerActivities(session.workerActivities ?? [], session)}
      />
    </main>
  );
}
createRoot(document.getElementById('root')!).render(<Fixture />);
