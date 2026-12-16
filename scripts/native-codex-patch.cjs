'use strict';
const HEADER_START = '/* COWORK_CODEX_WORKER_BOOTSTRAP_START */';
const HEADER_END = '/* COWORK_CODEX_WORKER_BOOTSTRAP_END */';
const HEADER = `\nimport { createRequire as __coworkWorkerRequire } from 'node:module';
const __coworkCodexWorker = process.env.COWORK_RUNTIME_CODEX_MODULE
  ? __coworkWorkerRequire(import.meta.url)(process.env.COWORK_RUNTIME_CODEX_MODULE).bindCodexWorker(process.env.COWORK_RUNTIME_CODEX_CONFIG)
  : null;
delete process.env.COWORK_RUNTIME_CODEX_MODULE;
delete process.env.COWORK_RUNTIME_CODEX_CONFIG;
`;
const SITES = [
  [
    'COWORK_CODEX_SPAWN',
    'const { process: child, completion } = spawnManagedWorkloadProcess("codex", [...options.configArgs ?? [], "app-server", "--stdio"], {\n    ...options,\n    signal: controller.signal\n  });',
    'const __coworkLaunch = __coworkCodexWorker ? __coworkCodexWorker(options.env) : {command:"codex",env:options.env};\n  const { process: child, completion } = spawnManagedWorkloadProcess(__coworkLaunch.command, [...options.configArgs ?? [], "app-server", "--stdio"], {\n    ...options,\n    env: __coworkLaunch.env,\n    signal: controller.signal\n  });',
  ],
  [
    'COWORK_CODEX_MCP',
    'const config3 = deps.createTransport ? null : await discoverCloudToolsConfig(env4);',
    'const config3 = deps.createTransport || __coworkCodexWorker ? null : await discoverCloudToolsConfig(env4);',
  ],
  [
    'COWORK_CODEX_PREFLIGHT',
    'const running = spawnSubagentProcess(executable, args, {\n    cwd: getCurrentWorkingDirectory(),\n    env: env4,\n    signal\n  });',
    'const __coworkPreflight = executable === "codex" && __coworkCodexWorker ? __coworkCodexWorker(env4) : {command:executable,env:env4};\n  const running = spawnSubagentProcess(__coworkPreflight.command, args, {\n    cwd: getCurrentWorkingDirectory(),\n    env: __coworkPreflight.env,\n    signal\n  });',
  ],
  [
    'COWORK_CODEX_CAPTURE_ENV',
    'const { env: env4, secretEnv, mcpReminder } = await buildExternalWorkerLaunchEnv(options, deps);',
    'const { env: __coworkExternalParentEnv, secretEnv, mcpReminder } = await buildExternalWorkerLaunchEnv(options, deps);\n  const __coworkCodexMetadata = options.type === "codex" && __coworkCodexWorker ? __coworkCodexWorker(__coworkExternalParentEnv).env : null;\n  const env4 = __coworkCodexMetadata ? {...__coworkExternalParentEnv, CODEX_HOME:__coworkCodexMetadata.CODEX_HOME, VOLTA_HOME:__coworkCodexMetadata.VOLTA_HOME} : __coworkExternalParentEnv;',
  ],
  [
    'COWORK_CODEX_ACTIVITY_EVENT',
    'const at = isoOrUndefined(options.at) ?? log3.now().toISOString();',
    '__coworkCodexWorker?.progress?.(getSubagentById(subagentId), event);\n  const at = isoOrUndefined(options.at) ?? log3.now().toISOString();',
  ],
  [
    'COWORK_CODEX_ACTIVITY_REGISTER',
    'store.agents.set(id, agent);\n  notifyListeners();\n}\nfunction updateSubagent',
    'store.agents.set(id, agent);\n  __coworkCodexWorker?.progress?.(agent, {type:"task_state"});\n  notifyListeners();\n}\nfunction updateSubagent',
  ],
  [
    'COWORK_CODEX_ACTIVITY_STATE',
    'store.agents.set(id, updatedAgent);\n  observeStateChange(agent, updatedAgent);',
    'store.agents.set(id, updatedAgent);\n  __coworkCodexWorker?.progress?.(updatedAgent, {type:"task_state"});\n  observeStateChange(agent, updatedAgent);',
  ],
  [
    'COWORK_CODEX_ACTIVITY_COMPLETE',
    'store.agents.set(id, updatedAgent);\n  observeStateChange(agent, updatedAgent, resultIdentity, report ?? result.error);',
    'store.agents.set(id, updatedAgent);\n  __coworkCodexWorker?.progress?.(updatedAgent, {type:"task_state"});\n  observeStateChange(agent, updatedAgent, resultIdentity, report ?? result.error);',
  ],
];
function restore(source, start, end, replacement, original) {
  const a = source.indexOf(start),
    b = source.indexOf(end);
  if (a < 0 && b < 0) return source;
  if (
    a < 0 ||
    b < a ||
    source.indexOf(start, a + start.length) >= 0 ||
    source.indexOf(end, b + end.length) >= 0 ||
    source.slice(a + start.length, b) !== replacement
  )
    throw Error('CODEX_WORKER_PATCH_CONTENT_MISMATCH');
  return source.slice(0, a) + original + source.slice(b + end.length);
}
function restoreCodexPatch(source) {
  source = restore(source, HEADER_START, HEADER_END, HEADER, '');
  for (const [name, original, replacement] of SITES)
    source = restore(source, `/* ${name}_START */`, `/* ${name}_END */`, replacement, original);
  return source;
}
function applyCodexPatch(source) {
  for (const [name, original, replacement] of SITES) {
    if (source.split(original).length !== 2) throw Error('CODEX_WORKER_PATCH_SITE_MISMATCH');
    source = source.replace(original, `/* ${name}_START */${replacement}/* ${name}_END */`);
  }
  const at = source.startsWith('#!') ? source.indexOf('\n') + 1 : 0;
  return source.slice(0, at) + HEADER_START + HEADER + HEADER_END + source.slice(at);
}
module.exports = { applyCodexPatch, restoreCodexPatch, SITES, HEADER_START, HEADER_END };
