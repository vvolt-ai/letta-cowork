'use strict';

// Local native Agent launches a separate CLI process. The bundled CLI loads
// only this process's relay-verified Cowork definitions before preparing input.
const start = '/* COWORK_HEADLESS_CHILD_TOOLS_V1_START */';
const end = '/* COWORK_HEADLESS_CHILD_TOOLS_V1_END */';
const original = `async function prepareHeadlessToolExecutionContext(params) {
  const preparedToolContext = await prepareToolExecutionContextForScope({`;
const legacyReplacement = `async function prepareHeadlessToolExecutionContext(params) {
  let coworkAliases;
  if (process.env.COWORK_NATIVE_CHILD_TOOLS === "1" && process.env.LETTA_CODE_AGENT_ROLE === "subagent" && process.env.LETTA_DISPATCH_WORKER === "1") {
    const base = new URL(process.env.LETTA_BASE_URL);
    if (base.protocol !== "http:" || base.hostname !== "127.0.0.1" || !process.env.LETTA_API_KEY) throw Error("Cowork child relay is unavailable");
    const scope = { parentAgentId: process.env.LETTA_PARENT_AGENT_ID, parentConversationId: process.env.LETTA_PARENT_CONVERSATION_ID, conversationId: params.conversationId };
    const request = async (body, signal) => {
      const response = await fetch(new URL("/_cowork/child-tool", base), { method: "POST", redirect: "error",
        signal, headers: { authorization: "Bearer " + process.env.LETTA_API_KEY, "content-type": "application/json" },
        body: JSON.stringify({ ...scope, ...body }) });
      if (!response.ok) throw Error("Cowork did not authorize this child tool scope");
      return response.json();
    };
    const catalog = await request({ kind: "catalog" }, AbortSignal.timeout(10000));
    if (!Array.isArray(catalog.tools) || typeof catalog.handle !== "string" || catalog.tools.length > 2 ||
        !catalog.tools.every(tool => /^cowork_[a-z0-9_]+_VeraMcp(?:ListTools|CallTool)_\\d+$/i.test(tool.name)))
      throw Error("Cowork child catalog is invalid");
    coworkAliases = catalog.tools.map(tool => tool.name);
    registerExternalTools(catalog.tools.map(tool => ({ ...tool, autoBackground: false,
      executor: (id, alias, input, context) => request({ kind: "invoke", handle: catalog.handle, id, alias, input }, context?.signal ?? AbortSignal.timeout(300000)) })));
  }
  const preparedToolContext = await prepareToolExecutionContextForScope({
    ...(coworkAliases ? { clientToolAllowlist: coworkAliases } : {}),`;
const replacement = legacyReplacement
  .replace('catalog.tools.length > 2', 'catalog.tools.length > 256')
  .replace('^cowork_[a-z0-9_]+_VeraMcp(?:ListTools|CallTool)_\\d+$', '^cowork_[0-9a-f]{10}_[a-zA-Z0-9_-]{1,38}_\\d+$');
const envStart = '/* COWORK_CHILD_ENV_V1_START */';
const envEnd = '/* COWORK_CHILD_ENV_V1_END */';
const envOriginal = 'delete childEnv[RUNTIME_ALLOWED_TOOLS_ENV];';
const envReplacement = `${envOriginal}
    if (childEnv.COWORK_NATIVE_CHILD_TOOLS === "1") {
      for (const key of (childEnv.COWORK_RUNTIME_SECRET_NAMES ?? "").split(",")) {
        if (/^[A-Za-z_][A-Za-z0-9_]{0,127}$/.test(key)) delete childEnv[key];
      }
      delete childEnv.COWORK_RUNTIME_SECRET_NAMES;
    }`;

function restoreSegment(source, start, end, original, ...replacements) {
  if (!source.includes(start) && !source.includes(end)) return source;
  const segment = replacements.map(value => start + value + end).find(value => source.includes(value));
  if (source.split(start).length !== 2 || source.split(end).length !== 2 || !segment)
    throw Error('COWORK_CHILD_TOOL_PATCH_CONTENT_MISMATCH');
  return source.replace(segment, original);
}

function restoreNativeChildToolPatch(source) {
  return restoreSegment(restoreSegment(source, start, end, original, replacement, legacyReplacement),
    envStart, envEnd, envOriginal, envReplacement);
}
function applyNativeChildToolPatch(source) {
  if (source.split(original).length !== 2 || source.split(envOriginal).length !== 2) throw Error('COWORK_CHILD_TOOL_PATCH_SITE_MISMATCH');
  return source.replace(original, start + replacement + end).replace(envOriginal, envStart + envReplacement + envEnd);
}

module.exports = { restoreNativeChildToolPatch, applyNativeChildToolPatch };
