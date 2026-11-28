// Offline metadata benchmark only: no handlers, files/agent memory, model or
// provider/remote requests. Run after bun run transpile:electron.
import { performance } from 'node:perf_hooks';
import { getClientToolsForWire } from '../dist-electron/services/client-tools/index.js';
import {
  DesktopToolCatalog,
  DESKTOP_INVOKE,
} from '../dist-electron/libs/runner/sdk/tool-catalog.js';
const definitions = getClientToolsForWire();
const catalog = new DesktopToolCatalog(definitions),
  bootstrap = catalog.bootstrap();
const bytes = (value) =>
  Buffer.byteLength(typeof value === 'string' ? value : JSON.stringify(value));
const reduction = (before, after) => Number((100 * (1 - after / before)).toFixed(2));
const focused = catalog.discovery({ query: 'Write', includeSchemas: true, limit: 1 }, definitions);
const parsed = JSON.parse(focused),
  write = parsed.tools.find((t) => t.name === 'Write');
if (!write) throw Error('Expected exact Write schema in the focused fixture.');
const setup = [],
  lookup = [],
  validation = [];
for (let i = 0; i < 50; i++) {
  let start = performance.now();
  const c = new DesktopToolCatalog(definitions);
  c.bootstrap();
  setup.push(performance.now() - start);
  start = performance.now();
  c.discovery({ query: 'Write', includeSchemas: true, limit: 1 }, definitions);
  lookup.push(performance.now() - start);
  start = performance.now();
  c.resolve(
    DESKTOP_INVOKE,
    {
      toolName: 'Write',
      args: { file_path: '/synthetic-fixture/not-executed.ts', content: 'Never executed' },
    },
    definitions,
  );
  validation.push(performance.now() - start);
}
const median = (a) => [...a].sort((a, b) => a - b)[Math.floor(a.length / 2)];
const before = bytes(definitions),
  after = bytes(bootstrap),
  selectedExtra = bytes(focused);
console.log(
  JSON.stringify(
    {
      offline: true,
      handlersExecuted: false,
      modelLatencyMeasured: false,
      modelTokenizationMeasured: false,
      fullCatalogTools: definitions.length,
      bootstrapTools: bootstrap.length,
      bootstrapNames: bootstrap.map((t) => t.name),
      toolDefinitionBytes: { before, after, reductionPercent: reduction(before, after) },
      focusedWriteDiscovery: {
        responseBytes: selectedExtra,
        afterBootstrapPlusDiscoveryBytes: after + selectedExtra,
        reductionVersusFullDefinitionsPercent: reduction(before, after + selectedExtra),
      },
      metadataOnlyMedianMs: {
        catalogSetup: median(setup),
        discovery: median(lookup),
        firstTargetValidation: median(validation),
      },
      thinAllowlistRemainsDirect:
        new DesktopToolCatalog(definitions.slice(0, 2)).progressive === false,
      caveat:
        'Serialized desktop definition bytes only, not entire requests or measured tokens. Core/SDK context, memory and history remain. First-use discovery can add a model/tool round trip; no end-to-end speed or billing gain is established.',
    },
    null,
    2,
  ),
);
