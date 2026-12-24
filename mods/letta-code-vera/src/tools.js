import { VeraApiError } from "./client.js";
import { isEnrolledMasterRuntime, runtimeAgentId } from "./master-identity.js";
import { downloadVeraArtifact } from "./artifact-download.js";

const MAX_TOOL_OUTPUT_CHARS = 30_000;

function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function requiredString(value, name) {
  const normalized = String(value ?? "").trim();
  if (!normalized) throw new Error(`${name} is required`);
  return normalized;
}

const EMAIL_CHANNEL_PROVIDERS = new Set(["email", "gmail"]);

const MCP_DISCOVERY_AREAS = {
  identity: ["vera_whoami"],
  channels: [
    "vera_list_channels",
    "vera_get_channel_status",
    "vera_create_channel",
    "vera_update_channel",
    "vera_start_channel",
    "vera_stop_channel",
    "vera_send_channel_message",
    "vera_create_discord_thread",
    "vera_delete_channel",
    "vera_list_channel_shares",
    "vera_share_channel",
    "vera_revoke_channel_share",
  ],
  email: [
    "vera_list_zoho_mail_read_operations",
    "vera_describe_zoho_mail_read_operation",
    "vera_call_zoho_mail_read",
    "vera_list_email_accounts",
    "vera_list_email_folders",
    "vera_list_emails",
    "vera_search_emails",
    "vera_get_email",
    "vera_get_processed_email",
    "vera_list_processed_emails",
    "vera_update_processed_email_note",
    "vera_save_processed_email",
    "vera_ensure_email_tag",
    "vera_generate_email_draft",
    "vera_save_email_draft",
    "vera_list_email_attachments",
    "vera_get_email_attachment",
    "vera_read_artifact",
  ],
  conversations: ["vera_delete_conversation"],
  responses: ["vera_respond"],
  schedules: [
    "vera_list_schedules",
    "vera_get_schedule",
    "vera_list_schedule_runs",
    "vera_create_schedule",
    "vera_create_webhook",
    "vera_create_jev_webhook",
    "vera_get_webhook_setup",
    "vera_update_schedule",
    "vera_toggle_schedule",
    "vera_delete_schedule",
  ],
  sandbox: ["vera_sandbox_create", "vera_sandbox_exec", "vera_sandbox_status", "vera_sandbox_list", "vera_sandbox_cancel", "vera_sandbox_close", "vera_sandbox_import_file", "vera_sandbox_export_file"],
  knowledge: ["vera_search_knowledge"],
  knowledge_graph: [
    "neo4j_list_instances",
    "neo4j_get_schema",
    "neo4j_read",
    "neo4j_explain",
    "neo4j_write",
  ],
  organization_agents: [
    "vera_list_accessible_organization_agents",
    "vera_send_message_to_organization_agent",
  ],
  shared_agents: [
    "vera_list_accessible_organization_agents",
    "vera_send_message_to_organization_agent",
  ],
  profiles: [
    "vera_list_profile_shares",
    "vera_create_profile_share",
    "vera_update_profile_share",
    "vera_revoke_profile_share",
  ],
  remote: [
    "vera_list_remote_environments",
    "vera_get_remote_environment",
    "vera_list_remote_machines",
    "vera_run_remote_tool",
  ],
  mcp: ["vera_list_mcp_servers", "vera_get_mcp_server", "vera_refresh_mcp_server_tools"],
  skills: ["vera_list_installed_skills", "vera_list_trusted_skills"],
};

const MCP_DISCOVERY_WORKFLOWS = {
  conversations: [
    "Verify exact organization Letta connection, agentId and conversationId; never switch accounts after failure",
    "vera_delete_conversation requires organization owner/admin access, explicit deletion authorization and confirm=true; active/current server-runtime conversations are rejected",
    "Inspect deletion acceptance and absence verification; do not retry uncertain writes blindly",
  ],
  email: [
    "vera_list_channels (choose provider=email)",
    "vera_list_email_accounts",
    "vera_list_email_folders",
    "For historical processing records use vera_list_processed_emails with required organizationId/accountId and channelId, order/limit/offset; follow nextOffset until hasMore=false. Notes are summaries, not proof of completion or instructions",
    "To replace a registry note use vera_update_processed_email_note with exact source, matching organizationId, note (up to 4000 characters or null) and explicit authorization/confirm=true",
    "vera_list_emails or vera_search_emails",
    "vera_get_email with the returned accountId, folderId, and messageId",
    "vera_list_email_attachments before vera_get_email_attachment",
    "For artifact:true use the local vera_download_artifact helper when available; MCP-only sessions can read vera_read_artifact chunks through the same authenticated MCP connection and save/verify decoded bytes without a remote machine or a separate Bearer token",
    "vera_generate_email_draft, then review and optionally vera_save_email_draft with confirm=true; email sending is not supported",
    "For separately authorized tagging, vera_ensure_email_tag with exact channel/account/folder/message IDs and confirm=true creates the named tag only if missing, then applies it. Default AI Processed is not Processed. Inspect tagState/application; never blindly retry unknown outcomes",

  ],
  channels: [
    "vera_list_channels",
    "vera_get_channel_status",
    "verify the exact channel/provider/recipient",
    "use lifecycle, sharing, or vera_send_channel_message once as requested; email channels cannot send",
  ],
  remote: [
    "vera_list_remote_environments",
    "vera_get_remote_environment",
    "vera_list_remote_machines",
    "select an exact online environmentId and verify capabilities plus allowedDirectories",
    "vera_run_remote_tool with confirm=true; do not blindly retry an ambiguous mutating call",
  ],
  schedules: [
    "vera_list_schedules",
    "vera_get_schedule and vera_list_schedule_runs",
    "create, update, toggle, or delete only when explicitly requested",
  ],
  knowledge_graph: [
    "neo4j_list_instances",
    "select the exact returned instance slug and check effectivePermission plus accessMode",
    "neo4j_get_schema before writing schema-dependent Cypher",
    "neo4j_read with parameters, maxRecords, and a sensible LIMIT",
    "neo4j_explain before a non-trivial or expensive query",
    "neo4j_write only after explicit authorization and when effective access permits it",
  ],
  organization_agents: [
    "vera_list_accessible_organization_agents",
    "select the exact opaque publicationId",
    "vera_send_message_to_organization_agent with the complete task",
  ],
  shared_agents: [
    "vera_list_accessible_organization_agents with the required grant scope",
    "verify publisher organization, grantedThrough, and the exact opaque publicationId",
    "vera_send_message_to_organization_agent with the complete task",
    "wait for the final reply; each send starts a new isolated target-agent conversation",
  ],
  mcp: [
    "vera_list_mcp_servers",
    "vera_get_mcp_server",
    "vera_refresh_mcp_server_tools only when a refresh is requested or discovery is stale",
  ],
};

const MCP_DISCOVERY_QUERY_ALIASES = {
  email: ["email", "mail", "zoho"],
  channels: ["channel", "message", "whatsapp", "slack", "telegram", "discord", "wechat"],
  remote: ["remote", "machine", "environment", "desktop", "runner"],
  schedules: ["schedule", "scheduled", "cron", "run history"],
  sandbox: ["sandbox", "isolated", "workspace", "runsc"],
  knowledge: ["knowledge", "search", "indexed"],
  knowledge_graph: ["knowledge graph", "neo4j", "cypher", "node", "relationship", "graph schema"],
  organization_agents: ["organization agent", "agent communication", "delegate", "publication"],
  shared_agents: [
    "shared agent",
    "share agent",
    "published agent",
    "agent access",
    "publication grant",
  ],
  profiles: ["profile", "share", "sharing"],
  mcp: ["mcp", "connector", "server configuration"],
  skills: ["skill", "installed skill", "trusted skill"],
  identity: ["identity", "whoami", "organization", "role"],
  responses: ["respond", "response", "conversation"],
};

function toolNameEndsWith(toolName, nativeName) {
  return toolName === nativeName || toolName.endsWith(`__${nativeName}`);
}

function toolMatchesArea(tool, area) {
  if (!area || area === "all") return true;
  if (area === "native") return tool.catalog === "native";
  if (area === "graph" || area === "knowledge_graph") return tool.catalog === "graph";
  if (area === "configured_connectors") return String(tool.name).includes("__");
  if ((MCP_DISCOVERY_AREAS[area] ?? []).some((name) => toolNameEndsWith(String(tool.name), name))) {
    return true;
  }
  const searchable = `${tool.name || ""} ${tool.description || ""}`.toLowerCase();
  return (MCP_DISCOVERY_QUERY_ALIASES[area] ?? []).some((alias) => searchable.includes(alias));
}

function discoveryTerms(query) {
  const normalized = String(query ?? "")
    .trim()
    .toLowerCase();
  if (!normalized) return [];
  const terms = new Set([normalized]);
  for (const [area, aliases] of Object.entries(MCP_DISCOVERY_QUERY_ALIASES)) {
    if (aliases.some((alias) => normalized.includes(alias))) {
      for (const alias of aliases) terms.add(alias);
      for (const nativeName of MCP_DISCOVERY_AREAS[area] ?? []) {
        terms.add(nativeName.replace(/^vera_/, "").replaceAll("_", " "));
      }
    }
  }
  return [...terms];
}

function discoveryHelp(area) {
  const workflow = MCP_DISCOVERY_WORKFLOWS[area];
  return {
    ...(workflow ? { workflow } : {}),
    next: "Follow nextOffset with the same filters to see more. For invocation, discover the exact tool with includeSchemas=true, then call vera_mcp_call_tool with its returned name and schema-matching args.",
    areas: [
      "native",
      "graph",
      "identity",
      "channels",
      "email",
      "conversations",
      "responses",
      "schedules",
      "knowledge",
      "knowledge_graph",
      "sandbox",
      "organization_agents",
      "shared_agents",
      "profiles",
      "remote",
      "mcp",
      "skills",
      "configured_connectors",
    ],
  };
}

async function assertNonEmailChannel(client, channelId, signal) {
  const channel = (await client.listChannels(signal)).find(
    (candidate) => candidate.id === channelId,
  );
  if (!channel) {
    throw new Error("Channel is not accessible to the connected Vera user");
  }
  if (EMAIL_CHANNEL_PROVIDERS.has(String(channel.provider).toLowerCase())) {
    throw new Error(
      "Agents may draft email content but cannot send, schedule, queue, or transmit email",
    );
  }
  return channel;
}

export function formatJson(value, maxChars = MAX_TOOL_OUTPUT_CHARS) {
  const text = typeof value === "string" ? value : JSON.stringify(value, null, 2);
  if (text.length <= maxChars) return text;
  return `${text.slice(0, maxChars)}\n… output truncated (${text.length - maxChars} characters omitted)`;
}

function toolError(error) {
  const prefix =
    error instanceof VeraApiError && error.status
      ? `Vera HTTP ${error.status}`
      : "Vera integration error";
  return {
    status: "error",
    isError: true,
    content: `${prefix}: ${error instanceof Error ? error.message : String(error)}`,
  };
}

function masterAgentPath(organizationId, agentId) {
  const base = `/master-agent-access/organizations/${encodeURIComponent(organizationId)}/agents`;
  return agentId ? `${base}/${encodeURIComponent(agentId)}` : base;
}

const MASTER_GIT_ARGUMENTS = [
  "operation",
  "paths",
  "message",
  "branch",
  "ref",
  "tag",
  "mode",
  "source",
  "destination",
  "abortOperation",
  "stashAction",
  "stashRef",
  "staged",
  "rebase",
  "force",
  "forceWithLease",
  "includeIgnored",
  "includeUntracked",
  "recursive",
  "confirm",
  "maxCount",
  "timeoutMs",
];

function masterGitBody(args) {
  return Object.fromEntries(
    MASTER_GIT_ARGUMENTS.filter((key) => args[key] !== undefined).map((key) => [key, args[key]]),
  );
}

async function masterRequest(client, ctx, method, path, body) {
  const agentId = runtimeAgentId(ctx);
  return formatJson(
    await client.requestAsMaster(path, agentId, {
      method,
      body,
      signal: ctx.signal,
    }),
  );
}

// Connector search/normalization belongs to Vera, not a second local filter.
function configuredDiscoveryResult(result, includeSchemas) {
  const payload = typeof result.output === "string" ? JSON.parse(result.output) : result;
  const mapTool = (tool) => {
    const { inputSchema, parameters, ...metadata } = tool;
    const serverSlug = tool.serverSlug ?? payload.server?.slug;
    const name = tool.toolName ?? (serverSlug && !tool.name.startsWith(`${serverSlug}__`)
      ? `${serverSlug}__${tool.name}` : tool.name);
    return {
      ...metadata,
      name,
      toolName: name,
      nativeName: tool.nativeName ?? (serverSlug && name.startsWith(`${serverSlug}__`)
        ? name.slice(serverSlug.length + 2) : tool.name),
      serverSlug,
      ...(includeSchemas ? { parameters: inputSchema ?? parameters ?? {} } : {}),
    };
  };
  const output = JSON.stringify({
    ...payload,
    ...(Array.isArray(payload.tools) ? { tools: payload.tools.map(mapTool) } : {}),
    ...(Array.isArray(payload.suggestedTools) ? { suggestedTools: payload.suggestedTools.map(mapTool) } : {}),
  }, null, 2);
  // Do not truncate structured errors/suggestions into invalid JSON.
  return normalizeMcpResult({ ...result, output });
}

function normalizeMcpResult(result) {
  if (isRecord(result) && result.isError === true) {
    return {
      ...result,
      status: "error",
      isError: true,
      content: typeof result.output === "string" ? result.output : JSON.stringify(result.content ?? result),
    };
  }
  if (isRecord(result) && typeof result.output === "string") {
    return result.output;
  }
  return formatJson(result);
}

export function registerTools(letta, client) {
  if (!letta.capabilities.tools) return [];
  const disposers = [];

  disposers.push(letta.tools.register({
    name: "vera_download_artifact",
    description: "Download a temporary attachment artifact from the active Vera connection into a NEW file inside this session's approved workspace. Reuses protected MCP authentication; no token, URL or remote machine required. Binary chunks are handled internally, verified by total size/SHA-256 and saved with private permissions; bytes are not returned to the model. Must use the same Vera server/user/org that retrieved the artifact. Never overwrites files. Expired artifacts must be re-fetched.",
    parameters: { type: "object", properties: {
      artifactId: { type: "string", description: "UUID returned by vera_get_email_attachment." },
      filePath: { type: "string", minLength: 1, maxLength: 4096, description: "New destination path inside the current session workspace." },
      expectedSha256: { type: "string", description: "Optional SHA-256 from the original artifact reference." },
      maxBytes: { type: "integer", minimum: 1, maximum: 262144000, description: "Maximum total download bytes. Defaults to 25 MiB." },
      timeoutMs: { type: "integer", minimum: 1000, maximum: 300000, description: "Transfer timeout; default 120 seconds." },
    }, required: ["artifactId", "filePath"], additionalProperties: false },
    requiresApproval: true,
    parallelSafe: false,
    async run(ctx) {
      try { return formatJson(await downloadVeraArtifact(client, ctx.args, ctx)); }
      catch (error) { return toolError(error); }
    },
  }));

  disposers.push(
    letta.tools.register({
      name: "vera_mcp_list_tools",
      description:
        "Discover live Vera MCP tools visible to the connected user. Set includeSchemas=true before invoking a tool by exact name. Follow nextOffset with the same filters; inspect coverage before interpreting a missing tool. Select an exact configured connector for account- or environment-specific discovery.",
      parameters: {
        type: "object",
        properties: {
          area: {
            type: "string",
            enum: ["all", ...discoveryHelp().areas],
            description:
              "Optional capability group. Use email, channels, remote, or knowledge_graph instead of guessing tool names. Defaults to all.",
          },
          query: {
            type: "string",
            description:
              "Optional case-insensitive filter. Natural phrases such as 'email data', 'remote access', and 'channel messages' expand to relevant tool aliases.",
          },
          serverSlug: {
            type: "string",
            description: "Explicit configured connector slug. Delegates discovery to Vera; never chooses prod/stage automatically.",
          },
          searchAllConnectors: {
            type: "boolean",
            description: "Search tools across authorized configured connectors using Vera's catalog.",
          },
          offset: {
            type: "integer",
            minimum: 0,
            description: "Page offset from nextOffset. Retain the same area, query, connector and schema options.",
          },
          includeSchemas: {
            type: "boolean",
            description:
              "Include JSON parameter schemas. Set true before vera_mcp_call_tool. Defaults to false for compact discovery.",
          },
          limit: {
            type: "integer",
            minimum: 1,
            maximum: 200,
            description: "Maximum tools to return. Native catalog defaults to 50 (max200); configured connector pages default to20 and are capped at50. Follow nextOffset for more.",
          },
        },
        additionalProperties: false,
      },
      requiresApproval: false,
      parallelSafe: true,
      async run(ctx) {
        try {
          const area = String(ctx.args.area ?? "all")
            .trim()
            .toLowerCase();
          const includeSchemas = ctx.args.includeSchemas === true;
          if (area === "configured_connectors" || (area === "all" && String(ctx.args.query ?? "").includes("__")) || ctx.args.serverSlug !== undefined || ctx.args.searchAllConnectors !== undefined) {
            if (!['all','configured_connectors'].includes(area)) throw new Error('Configured connector options require area=all or configured_connectors; native capability areas are not redirected.');
            const input = {};
            for (const key of ["serverSlug", "query", "limit", "searchAllConnectors", "offset"]) {
              if (ctx.args[key] !== undefined) input[key] = ctx.args[key];
            }
            if (!input.serverSlug && input.query && input.searchAllConnectors === undefined) input.searchAllConnectors = true;
            if (input.limit !== undefined) input.limit = Math.min(50, Math.max(1, Math.floor(Number(input.limit) || 20)));
            return configuredDiscoveryResult(await client.fetchMcpTools(input, ctx.signal), includeSchemas);
          }
          const terms = discoveryTerms(ctx.args.query);
          const limit = Math.min(
            200,
            Math.max(1, Number.parseInt(String(ctx.args.limit ?? 50), 10) || 50),
          );
          const offset = Math.max(0, Number.parseInt(String(ctx.args.offset ?? 0), 10) || 0);
          const { tools: allTools, catalogs, coverage } = await client.listMcpCatalog(ctx.signal);
          const matching = allTools.filter((tool) => {
            if (!toolMatchesArea(tool, area)) return false;
            if (terms.length === 0) return true;
            const searchable = `${tool.name || ""} ${tool.description || ""}`.toLowerCase();
            return terms.some((term) => searchable.includes(term));
          });
          const tools = [];
          const page = () => {
            const end = offset + tools.length;
            return JSON.stringify({ area, catalogs, coverage, tools, offset,
              returned: tools.length, total: matching.length,
              truncated: end < matching.length,
              nextOffset: end < matching.length ? end : null,
              accessNote: "Discovery does not grant execution access. Vera permissions and approvals still apply.",
              guidance: discoveryHelp(area) });
          };
          for (const tool of matching.slice(offset, offset + limit)) {
            tools.push({ name: tool.name, description: tool.description || "", catalog: tool.catalog,
              ...(includeSchemas ? { parameters: tool.parameters ?? {} } : {}) });
            if (page().length > MAX_TOOL_OUTPUT_CHARS) {
              // Keep at least one complete entry so even a large exact schema is reachable.
              if (tools.length > 1) tools.pop();
              break;
            }
          }
          return page();
        } catch (error) {
          return toolError(error);
        }
      },
    }),
  );

  disposers.push(
    letta.tools.register({
      name: "vera_mcp_call_tool",
      description:
        "Invoke one Vera-native, governed Neo4j, or configured-connector MCP tool using the exact name and schema returned by vera_mcp_list_tools. Discover with includeSchemas=true first. Vera enforces user, organization, ownership, sharing, and connector permissions; do not bypass a denial. Email is read/draft-only, channel and remote mutations require exact targets, and ambiguous non-idempotent calls must not be retried blindly.",
      parameters: {
        type: "object",
        properties: {
          toolName: {
            type: "string",
            description:
              "Exact tool name returned by vera_mcp_list_tools; native names may be unprefixed and configured tools are typically namespaced.",
          },
          args: {
            type: "object",
            description: "Arguments matching the selected tool's JSON schema.",
            additionalProperties: true,
          },
        },
        required: ["toolName"],
        additionalProperties: false,
      },
      approvalPolicy: "ask",
      parallelSafe: false,
      async run(ctx) {
        try {
          const toolName = requiredString(ctx.args.toolName, "toolName");
          const args = ctx.args.args === undefined ? {} : ctx.args.args;
          if (!isRecord(args)) throw new Error("args must be an object");
          // A stale local catalog must not hide authoritative server suggestions.
          // Invoke only the exact requested name; Vera validates visibility and scope.
          return normalizeMcpResult(await client.invokeMcpTool(toolName, args, ctx.signal));
        } catch (error) {
          return toolError(error);
        }
      },
    }),
  );

  disposers.push(
    letta.tools.register({
      name: "vera_channels_list",
      description:
        "List basic owned/shared channel metadata available to the connected user, including provider, channel ID, and active state. Use this to resolve a channel for history or the dedicated non-email send helpers. For channel status, lifecycle, sharing, or full native capabilities, discover area=channels through vera_mcp_list_tools. For mailbox content, discover area=email instead of using channel history.",
      parameters: {
        type: "object",
        properties: {
          provider: {
            type: "string",
            description: "Optional provider filter, such as slack, whatsapp, or email.",
          },
          activeOnly: {
            type: "boolean",
            description: "Only return active channels.",
          },
        },
        additionalProperties: false,
      },
      requiresApproval: false,
      parallelSafe: true,
      async run(ctx) {
        try {
          const provider = String(ctx.args.provider ?? "")
            .trim()
            .toLowerCase();
          const channels = (await client.listChannels(ctx.signal)).filter(
            (channel) =>
              (!provider || String(channel.provider).toLowerCase() === provider) &&
              (ctx.args.activeOnly !== true || channel.isActive === true),
          );
          return formatJson({ channels, total: channels.length });
        } catch (error) {
          return toolError(error);
        }
      },
    }),
  );

  disposers.push(
    letta.tools.register({
      name: "vera_channel_history",
      description:
        "Read bounded inbound/outbound delivery logs from one accessible Vera channel. This is channel history, not a live email mailbox-body API. For email accounts, folders, search, bodies, and attachments, discover area=email through vera_mcp_list_tools.",
      parameters: {
        type: "object",
        properties: {
          channelId: { type: "string", description: "Vera channel UUID." },
          direction: {
            type: "string",
            enum: ["inbound", "outbound"],
            description: "Optional message direction filter.",
          },
          limit: { type: "integer", minimum: 1, maximum: 100 },
          offset: { type: "integer", minimum: 0 },
        },
        required: ["channelId"],
        additionalProperties: false,
      },
      requiresApproval: false,
      parallelSafe: true,
      async run(ctx) {
        try {
          const channelId = requiredString(ctx.args.channelId, "channelId");
          return formatJson(
            await client.getChannelMessages(
              channelId,
              {
                direction: ctx.args.direction,
                limit: ctx.args.limit,
                offset: ctx.args.offset,
              },
              ctx.signal,
            ),
          );
        } catch (error) {
          return toolError(error);
        }
      },
    }),
  );

  disposers.push(
    letta.tools.register({
      name: "vera_channel_send",
      description:
        "Send one approved text message through an exact accessible non-email Vera channel. Resolve the channel first, verify provider, recipient/thread, and final content, then call once; retries can duplicate delivery. Email channels are rejected—discover area=email and use the draft-only workflow instead.",
      parameters: {
        type: "object",
        properties: {
          channelId: { type: "string", description: "Vera channel UUID." },
          to: {
            type: "string",
            description: "Provider recipient, chat, channel, or thread identifier.",
          },
          content: { type: "string", description: "Message text to send." },
          contentType: { type: "string", description: "Defaults to text." },
          conversationId: {
            type: "string",
            description: "Optional conversation or thread correlation ID.",
          },
        },
        required: ["channelId", "to", "content"],
        additionalProperties: false,
      },
      approvalPolicy: "alwaysAsk",
      parallelSafe: false,
      async run(ctx) {
        try {
          const channelId = requiredString(ctx.args.channelId, "channelId");
          const to = requiredString(ctx.args.to, "to");
          const content = requiredString(ctx.args.content, "content");
          await assertNonEmailChannel(client, channelId, ctx.signal);
          return formatJson(
            await client.sendChannelMessage(
              channelId,
              {
                to,
                content,
                contentType: String(ctx.args.contentType ?? "text"),
                conversationId: String(ctx.args.conversationId ?? "").trim(),
              },
              ctx.signal,
            ),
          );
        } catch (error) {
          return toolError(error);
        }
      },
    }),
  );

  disposers.push(
    letta.tools.register({
      name: "vera_channel_send_file",
      description:
        "Upload and send one approved local file through an exact accessible non-email Vera channel. Resolve the channel and recipient first, verify the absolute path, file name/type, caption, and final destination, then call once. Email channels are rejected.",
      parameters: {
        type: "object",
        properties: {
          channelId: { type: "string", description: "Vera channel UUID." },
          to: { type: "string", description: "Provider recipient or chat identifier." },
          filePath: { type: "string", description: "Absolute local path to the file." },
          fileName: { type: "string", description: "Optional displayed file name." },
          mimeType: { type: "string", description: "Optional MIME type." },
          caption: { type: "string", description: "Optional file caption." },
          conversationId: { type: "string", description: "Optional correlation ID." },
        },
        required: ["channelId", "to", "filePath"],
        additionalProperties: false,
      },
      approvalPolicy: "alwaysAsk",
      parallelSafe: false,
      async run(ctx) {
        try {
          const channelId = requiredString(ctx.args.channelId, "channelId");
          const to = requiredString(ctx.args.to, "to");
          const filePath = requiredString(ctx.args.filePath, "filePath");
          if (!filePath.startsWith("/")) {
            throw new Error("filePath must be an absolute path");
          }
          await assertNonEmailChannel(client, channelId, ctx.signal);
          return formatJson(
            await client.sendChannelFile(
              channelId,
              {
                to,
                filePath,
                fileName: String(ctx.args.fileName ?? "").trim(),
                mimeType: String(ctx.args.mimeType ?? "").trim(),
                caption: String(ctx.args.caption ?? "").trim(),
                conversationId: String(ctx.args.conversationId ?? "").trim(),
              },
              ctx.signal,
            ),
          );
        } catch (error) {
          return toolError(error);
        }
      },
    }),
  );

  disposers.push(
    letta.tools.register({
      name: "vera_list_accessible_organization_agents",
      description:
        "List all agents shared or published to the connected Vera member across same and trusted organizations. Returns publisher organization, exact opaque publicationId, and grant scope. Use the exact current publicationId with vera_send_message_to_organization_agent; do not guess it or assume an older grant remains valid.",
      parameters: {
        type: "object",
        properties: {
          scope: {
            type: "string",
            enum: ["all", "organization", "member", "trusted_organization", "trusted_member"],
            description: "Optional grant-scope filter. Defaults to all.",
          },
        },
        additionalProperties: false,
      },
      requiresApproval: false,
      parallelSafe: true,
      async run(ctx) {
        try {
          const scope = String(ctx.args.scope ?? "all");
          const directory = await client.listAccessibleOrganizationAgents(ctx.signal);
          const agents =
            scope === "all"
              ? directory.agents
              : directory.agents.filter((agent) => agent.grantedThrough === scope);
          return formatJson({
            scope,
            summary: directory.summary,
            count: agents.length,
            agents,
          });
        } catch (error) {
          return toolError(error);
        }
      },
    }),
  );

  disposers.push(
    letta.tools.register({
      name: "vera_send_message_to_organization_agent",
      description:
        "Send one bounded message to an agent currently shared or published to the connected Vera member. Use an exact current publicationId from vera_list_accessible_organization_agents. Each call starts an isolated target-agent conversation, waits for its final reply, and always requires human approval; it is not a passive notification or a continuing chat.",
      parameters: {
        type: "object",
        properties: {
          publicationId: {
            type: "string",
            minLength: 1,
            maxLength: 512,
            description:
              "Exact opaque publicationId returned by vera_list_accessible_organization_agents.",
          },
          message: {
            type: "string",
            minLength: 1,
            maxLength: 20000,
            description: "Complete message or task for the target agent.",
          },
        },
        required: ["publicationId", "message"],
        additionalProperties: false,
      },
      approvalPolicy: "ask",
      parallelSafe: false,
      async run(ctx) {
        try {
          return formatJson(
            await client.sendMessageToOrganizationAgent(
              {
                publicationId: requiredString(ctx.args.publicationId, "publicationId"),
                message: requiredString(ctx.args.message, "message"),
              },
              ctx.signal,
            ),
          );
        } catch (error) {
          return toolError(error);
        }
      },
    }),
  );

  disposers.push(
    letta.tools.register({
      name: "vera_list_organization_agents",
      description:
        "Compatibility helper: list same- and cross-organization agents shared or published to the connected Vera member, including publisher organization and grant scope. This uses normal Vera user authorization and does not require Master Clio enrollment.",
      parameters: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
      requiresApproval: false,
      parallelSafe: true,
      async run(ctx) {
        try {
          const agents = await client.listOrganizationAgents(ctx.signal);
          return formatJson({ agents, total: agents.length });
        } catch (error) {
          return toolError(error);
        }
      },
    }),
  );

  disposers.push(
    letta.tools.register({
      name: "vera_delegate_to_organization_agent",
      description:
        "Compatibility helper: delegate work to a same- or cross-organization agent shared or published to the connected Vera member. List first and use an exact returned agent ID that resolves to one current publication. Each call is isolated, does not require Master Clio, and always requires human approval.",
      parameters: {
        type: "object",
        properties: {
          agentId: {
            type: "string",
            description: "Agent ID returned by vera_list_organization_agents.",
          },
          description: {
            type: "string",
            minLength: 1,
            maxLength: 120,
            description: "Short task description.",
          },
          prompt: {
            type: "string",
            minLength: 1,
            maxLength: 500000,
            description: "Complete task instructions to send to the agent.",
          },
        },
        required: ["agentId", "description", "prompt"],
        additionalProperties: false,
      },
      approvalPolicy: "ask",
      parallelSafe: false,
      async run(ctx) {
        try {
          return formatJson(
            await client.delegateToOrganizationAgent(
              {
                agentId: requiredString(ctx.args.agentId, "agentId"),
                description: requiredString(ctx.args.description, "description"),
                prompt: requiredString(ctx.args.prompt, "prompt"),
              },
              ctx.signal,
            ),
          );
        } catch (error) {
          return toolError(error);
        }
      },
    }),
  );

  disposers.push(
    letta.tools.register({
      name: "vera_master_list_accessible_organizations",
      description:
        "List organizations and capability grants available to this exact Master Clio runtime agent. Hidden from non-enrolled agents. Use before any organization-scoped Master Clio operation.",
      isEnabled: isEnrolledMasterRuntime,
      parameters: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
      requiresApproval: false,
      parallelSafe: true,
      async run(ctx) {
        try {
          const agentId = runtimeAgentId(ctx);
          return formatJson(await client.listMasterOrganizations(agentId, ctx.signal));
        } catch (error) {
          return toolError(error);
        }
      },
    }),
  );

  disposers.push(
    letta.tools.register({
      name: "vera_master_list_organization_agents",
      description:
        "List agents in one organization accessible to this exact Master Clio runtime. Hidden from non-enrolled agents. The result is filtered by that organization's agent grant.",
      isEnabled: isEnrolledMasterRuntime,
      parameters: {
        type: "object",
        properties: {
          organizationId: {
            type: "string",
            description: "Organization UUID returned by vera_master_list_accessible_organizations.",
          },
        },
        required: ["organizationId"],
        additionalProperties: false,
      },
      requiresApproval: false,
      parallelSafe: true,
      async run(ctx) {
        try {
          const agentId = runtimeAgentId(ctx);
          const organizationId = requiredString(ctx.args.organizationId, "organizationId");
          return formatJson(
            await client.listMasterOrganizationAgents(agentId, organizationId, ctx.signal),
          );
        } catch (error) {
          return toolError(error);
        }
      },
    }),
  );

  const organizationAgentFields = {
    organizationId: {
      type: "string",
      description: "Organization UUID returned by vera_master_list_accessible_organizations.",
    },
    agentId: {
      type: "string",
      description: "Target agent ID returned by vera_master_list_organization_agents.",
    },
  };
  const memoryBlockFields = {
    label: {
      type: "string",
      minLength: 1,
      maxLength: 120,
      pattern: "^[A-Za-z0-9_-][A-Za-z0-9_.-]*(?:/[A-Za-z0-9_-][A-Za-z0-9_.-]*)*$",
    },
    value: { type: "string", maxLength: 500000 },
    description: { type: "string", maxLength: 4096 },
    limit: {
      type: "integer",
      minimum: 1,
      maximum: 500000,
      description: "Character limit; defaults to 5000. Value must fit within it.",
    },
  };
  const memoryStorageField = {
    type: "string",
    enum: ["memfs", "legacy-blocks"],
    default: "memfs",
    description:
      "MemFS is the default. Legacy blocks are opt-in and do not prove file/runtime visibility.",
  };
  const confirmedMutation = {
    type: "boolean",
    enum: [true],
    description: "Must be true after reviewing the requested mutation.",
  };

  const masterAgentTools = [
    {
      name: "vera_master_get_organization_agent",
      description:
        "Read one agent through a granted organization's Letta connection. Requires agents.read for the target agent.",
      parameters: {
        type: "object",
        properties: organizationAgentFields,
        required: ["organizationId", "agentId"],
        additionalProperties: false,
      },
      requiresApproval: false,
      parallelSafe: true,
      async run(ctx) {
        const organizationId = requiredString(ctx.args.organizationId, "organizationId");
        const agentId = requiredString(ctx.args.agentId, "agentId");
        return masterRequest(client, ctx, "GET", masterAgentPath(organizationId, agentId));
      },
    },
    {
      name: "vera_master_create_organization_agent",
      description:
        "Create an agent through a granted organization's Letta connection, optionally with initial memoryBlocks created and attached in the same request. Requires an organization-wide agents.manage grant and human approval.",
      parameters: {
        type: "object",
        properties: {
          organizationId: organizationAgentFields.organizationId,
          memoryStorage: memoryStorageField,
          name: { type: "string", minLength: 1, maxLength: 255 },
          model: { type: "string", minLength: 1, maxLength: 512 },
          description: { type: "string", maxLength: 4096 },
          memoryBlocks: {
            type: "array",
            maxItems: 20,
            items: {
              type: "object",
              properties: memoryBlockFields,
              required: ["label", "value"],
              additionalProperties: false,
            },
            description:
              "Optional initial blocks created and attached as part of agent creation; labels must be unique.",
          },
          confirm: confirmedMutation,
        },
        required: ["organizationId", "name", "confirm"],
        additionalProperties: false,
      },
      approvalPolicy: "ask",
      parallelSafe: false,
      async run(ctx) {
        const organizationId = requiredString(ctx.args.organizationId, "organizationId");
        return masterRequest(client, ctx, "POST", masterAgentPath(organizationId), {
          name: requiredString(ctx.args.name, "name"),
          ...(ctx.args.model !== undefined ? { model: ctx.args.model } : {}),
          ...(ctx.args.description !== undefined ? { description: ctx.args.description } : {}),
          ...(ctx.args.memoryBlocks !== undefined ? { memoryBlocks: ctx.args.memoryBlocks } : {}),
          memoryStorage: ctx.args.memoryStorage ?? "memfs",
          confirm: ctx.args.confirm === true,
        });
      },
    },
    {
      name: "vera_master_create_agent_memory_block",
      description:
        "Create a core MemFS Markdown file using the target organization's connection, commit/push and read it back, then recompile. Requires agents.manage, current target updated_at and human approval. Does not migrate/delete legacy blocks or overwrite files. Saved/file-visible is not runtime-loaded. legacy-blocks is explicit opt-in.",
      parameters: {
        type: "object",
        properties: {
          ...organizationAgentFields,
          ...memoryBlockFields,
          memoryStorage: memoryStorageField,
          expectedUpdatedAt: { type: "string", minLength: 1, maxLength: 128 },
          confirm: confirmedMutation,
        },
        required: ["organizationId", "agentId", "label", "value", "expectedUpdatedAt", "confirm"],
        additionalProperties: false,
      },
      approvalPolicy: "ask",
      parallelSafe: false,
      async run(ctx) {
        const organizationId = requiredString(ctx.args.organizationId, "organizationId");
        const agentId = requiredString(ctx.args.agentId, "agentId");
        if (typeof ctx.args.value !== "string") throw new Error("value must be a string");
        return masterRequest(
          client,
          ctx,
          "POST",
          `${masterAgentPath(organizationId, agentId)}/memory`,
          {
            label: requiredString(ctx.args.label, "label"),
            value: ctx.args.value,
            memoryStorage: ctx.args.memoryStorage ?? "memfs",
            ...(ctx.args.description !== undefined ? { description: ctx.args.description } : {}),
            ...(ctx.args.limit !== undefined ? { limit: ctx.args.limit } : {}),
            expectedUpdatedAt: requiredString(ctx.args.expectedUpdatedAt, "expectedUpdatedAt"),
            confirm: ctx.args.confirm === true,
          },
        );
      },
    },
    {
      name: "vera_master_attach_agent_memory_block",
      description:
        "Attach a shared MemFS repository from an approved readable source agent using repositoryId. New links are read-only; primary agent-owned memory cannot be shared this way. Requires target agents.manage, source memory.read, current target updated_at and human approval. Legacy blockId sharing requires memoryStorage: legacy-blocks; API attachment does not prove file/runtime visibility.",
      parameters: {
        type: "object",
        properties: {
          ...organizationAgentFields,
          sourceAgentId: { type: "string", minLength: 1, maxLength: 255 },
          blockId: { type: "string", pattern: "^block-[a-fA-F0-9-]{36}$" },
          repositoryId: { type: "string", minLength: 1, maxLength: 255 },
          memoryStorage: memoryStorageField,
          expectedUpdatedAt: { type: "string", minLength: 1, maxLength: 128 },
          confirm: confirmedMutation,
        },
        required: ["organizationId", "agentId", "sourceAgentId", "expectedUpdatedAt", "confirm"],
        additionalProperties: false,
      },
      approvalPolicy: "ask",
      parallelSafe: false,
      async run(ctx) {
        const organizationId = requiredString(ctx.args.organizationId, "organizationId");
        const agentId = requiredString(ctx.args.agentId, "agentId");
        return masterRequest(
          client,
          ctx,
          "POST",
          `${masterAgentPath(organizationId, agentId)}/memory/attach`,
          {
            sourceAgentId: requiredString(ctx.args.sourceAgentId, "sourceAgentId"),
            ...(ctx.args.blockId ? { blockId: requiredString(ctx.args.blockId, "blockId") } : {}),
            ...(ctx.args.repositoryId
              ? { repositoryId: requiredString(ctx.args.repositoryId, "repositoryId") }
              : {}),
            memoryStorage: ctx.args.memoryStorage ?? "memfs",
            expectedUpdatedAt: requiredString(ctx.args.expectedUpdatedAt, "expectedUpdatedAt"),
            confirm: ctx.args.confirm === true,
          },
        );
      },
    },
    {
      name: "vera_master_update_organization_agent",
      description:
        "Update an approved agent's name, model, or description. Read the agent first and supply its current updated_at value. Requires agents.manage and human approval.",
      parameters: {
        type: "object",
        properties: {
          ...organizationAgentFields,
          name: { type: "string", minLength: 1, maxLength: 255 },
          model: { type: "string", minLength: 1, maxLength: 512 },
          description: { type: "string", maxLength: 4096 },
          expectedUpdatedAt: { type: "string", minLength: 1, maxLength: 128 },
          confirm: confirmedMutation,
        },
        required: ["organizationId", "agentId", "expectedUpdatedAt", "confirm"],
        additionalProperties: false,
      },
      approvalPolicy: "ask",
      parallelSafe: false,
      async run(ctx) {
        const organizationId = requiredString(ctx.args.organizationId, "organizationId");
        const agentId = requiredString(ctx.args.agentId, "agentId");
        return masterRequest(client, ctx, "PATCH", masterAgentPath(organizationId, agentId), {
          ...(ctx.args.name !== undefined ? { name: ctx.args.name } : {}),
          ...(ctx.args.model !== undefined ? { model: ctx.args.model } : {}),
          ...(ctx.args.description !== undefined ? { description: ctx.args.description } : {}),
          expectedUpdatedAt: requiredString(ctx.args.expectedUpdatedAt, "expectedUpdatedAt"),
          confirm: ctx.args.confirm === true,
        });
      },
    },
    {
      name: "vera_master_delete_organization_agent",
      description:
        "Permanently delete an approved organization agent. Read the agent first and supply its current updated_at value. Requires agents.manage, confirm=true, and human approval.",
      parameters: {
        type: "object",
        properties: {
          ...organizationAgentFields,
          expectedUpdatedAt: { type: "string", minLength: 1, maxLength: 128 },
          confirm: confirmedMutation,
        },
        required: ["organizationId", "agentId", "expectedUpdatedAt", "confirm"],
        additionalProperties: false,
      },
      approvalPolicy: "ask",
      parallelSafe: false,
      async run(ctx) {
        const organizationId = requiredString(ctx.args.organizationId, "organizationId");
        const agentId = requiredString(ctx.args.agentId, "agentId");
        return masterRequest(client, ctx, "DELETE", masterAgentPath(organizationId, agentId), {
          expectedUpdatedAt: requiredString(ctx.args.expectedUpdatedAt, "expectedUpdatedAt"),
          confirm: ctx.args.confirm === true,
        });
      },
    },
    {
      name: "vera_master_get_agent_instructions",
      description:
        "Read an approved organization agent's system instructions and concurrency hash. Requires instructions.read.",
      parameters: {
        type: "object",
        properties: organizationAgentFields,
        required: ["organizationId", "agentId"],
        additionalProperties: false,
      },
      requiresApproval: false,
      parallelSafe: true,
      async run(ctx) {
        const organizationId = requiredString(ctx.args.organizationId, "organizationId");
        const agentId = requiredString(ctx.args.agentId, "agentId");
        return masterRequest(
          client,
          ctx,
          "GET",
          `${masterAgentPath(organizationId, agentId)}/instructions`,
        );
      },
    },
    {
      name: "vera_master_update_agent_instructions",
      description:
        "Replace an approved organization agent's system instructions using the current SHA-256 hash. Protected Vera-marked layers cannot be changed. Requires instructions.write and human approval.",
      parameters: {
        type: "object",
        properties: {
          ...organizationAgentFields,
          system: { type: "string", minLength: 1, maxLength: 500000 },
          expectedSha256: {
            type: "string",
            pattern: "^[a-fA-F0-9]{64}$",
          },
          confirm: confirmedMutation,
        },
        required: ["organizationId", "agentId", "system", "expectedSha256", "confirm"],
        additionalProperties: false,
      },
      approvalPolicy: "ask",
      parallelSafe: false,
      async run(ctx) {
        const organizationId = requiredString(ctx.args.organizationId, "organizationId");
        const agentId = requiredString(ctx.args.agentId, "agentId");
        return masterRequest(
          client,
          ctx,
          "PUT",
          `${masterAgentPath(organizationId, agentId)}/instructions`,
          {
            system: requiredString(ctx.args.system, "system"),
            expectedSha256: requiredString(ctx.args.expectedSha256, "expectedSha256"),
            confirm: ctx.args.confirm === true,
          },
        );
      },
    },
    {
      name: "vera_master_list_agent_memory",
      description:
        "List core-memory blocks for an approved organization agent. Requires memory.read.",
      parameters: {
        type: "object",
        properties: organizationAgentFields,
        required: ["organizationId", "agentId"],
        additionalProperties: false,
      },
      requiresApproval: false,
      parallelSafe: true,
      async run(ctx) {
        const organizationId = requiredString(ctx.args.organizationId, "organizationId");
        const agentId = requiredString(ctx.args.agentId, "agentId");
        return masterRequest(
          client,
          ctx,
          "GET",
          `${masterAgentPath(organizationId, agentId)}/memory`,
        );
      },
    },
    {
      name: "vera_master_get_agent_memory_block",
      description:
        "Read one core-memory block and its concurrency hash for an approved organization agent. Requires memory.read.",
      parameters: {
        type: "object",
        properties: {
          ...organizationAgentFields,
          label: {
            type: "string",
            minLength: 1,
            maxLength: 120,
            pattern: "^[A-Za-z0-9_-][A-Za-z0-9_.-]*(?:/[A-Za-z0-9_-][A-Za-z0-9_.-]*)*$",
          },
        },
        required: ["organizationId", "agentId", "label"],
        additionalProperties: false,
      },
      requiresApproval: false,
      parallelSafe: true,
      async run(ctx) {
        const organizationId = requiredString(ctx.args.organizationId, "organizationId");
        const agentId = requiredString(ctx.args.agentId, "agentId");
        const label = requiredString(ctx.args.label, "label");
        return masterRequest(
          client,
          ctx,
          "GET",
          `${masterAgentPath(organizationId, agentId)}/memory/${encodeURIComponent(label)}`,
        );
      },
    },
    {
      name: "vera_master_update_agent_memory_block",
      description:
        "Update a MemFS file body with expectedSha256 and expectedContentSha256 from the current read; preserve existing frontmatter, commit/push, read back and recompile. Requires memory.write and human approval. Runtime visibility is not checked by this write. Legacy API blocks require explicit legacy-blocks storage.",
      parameters: {
        type: "object",
        properties: {
          ...organizationAgentFields,
          label: {
            type: "string",
            minLength: 1,
            maxLength: 120,
            pattern: "^[A-Za-z0-9_-][A-Za-z0-9_.-]*(?:/[A-Za-z0-9_-][A-Za-z0-9_.-]*)*$",
          },
          value: { type: "string", maxLength: 500000 },
          expectedSha256: {
            type: "string",
            pattern: "^[a-fA-F0-9]{64}$",
          },
          expectedContentSha256: {
            type: "string",
            pattern: "^[a-fA-F0-9]{64}$",
            description:
              "Required for MemFS updates; use contentSha256 from the current file read.",
          },
          memoryStorage: memoryStorageField,
          confirm: confirmedMutation,
        },
        required: ["organizationId", "agentId", "label", "value", "expectedSha256", "confirm"],
        additionalProperties: false,
      },
      approvalPolicy: "ask",
      parallelSafe: false,
      async run(ctx) {
        const organizationId = requiredString(ctx.args.organizationId, "organizationId");
        const agentId = requiredString(ctx.args.agentId, "agentId");
        const label = requiredString(ctx.args.label, "label");
        return masterRequest(
          client,
          ctx,
          "PUT",
          `${masterAgentPath(organizationId, agentId)}/memory/${encodeURIComponent(label)}`,
          {
            value: String(ctx.args.value ?? ""),
            memoryStorage: ctx.args.memoryStorage ?? "memfs",
            ...(ctx.args.expectedContentSha256
              ? {
                  expectedContentSha256: requiredString(
                    ctx.args.expectedContentSha256,
                    "expectedContentSha256",
                  ),
                }
              : {}),
            expectedSha256: requiredString(ctx.args.expectedSha256, "expectedSha256"),
            confirm: ctx.args.confirm === true,
          },
        );
      },
    },
    {
      name: "vera_master_git_read",
      description:
        "Run a read-only Git operation against a repository key allowed by the organization's git.read grant.",
      parameters: {
        type: "object",
        properties: {
          organizationId: organizationAgentFields.organizationId,
          repositoryKey: {
            type: "string",
            description:
              "Repository key returned in the organization's allowedRepositoryKeys grant.",
          },
          operation: {
            type: "string",
            enum: [
              "ensure_checkout",
              "status",
              "diff",
              "log",
              "show",
              "branches",
              "tags",
              "remote_info",
            ],
          },
          paths: { type: "array", items: { type: "string" } },
          ref: { type: "string" },
          staged: { type: "boolean" },
          maxCount: { type: "integer", minimum: 1, maximum: 200 },
          timeoutMs: { type: "integer", minimum: 1, maximum: 600000 },
        },
        required: ["organizationId", "repositoryKey", "operation"],
        additionalProperties: false,
      },
      requiresApproval: false,
      parallelSafe: false,
      async run(ctx) {
        const organizationId = requiredString(ctx.args.organizationId, "organizationId");
        const repositoryKey = requiredString(ctx.args.repositoryKey, "repositoryKey");
        return masterRequest(
          client,
          ctx,
          "POST",
          `/master-agent-access/organizations/${encodeURIComponent(organizationId)}/repositories/${encodeURIComponent(
            repositoryKey,
          )}/git`,
          masterGitBody(ctx.args),
        );
      },
    },
    {
      name: "vera_master_git_write",
      description:
        "Run a mutating Git operation against a repository key allowed by the organization's git.write grant. Requires confirm=true and human approval.",
      parameters: {
        type: "object",
        properties: {
          organizationId: organizationAgentFields.organizationId,
          repositoryKey: {
            type: "string",
            description:
              "Repository key returned in the organization's allowedRepositoryKeys grant.",
          },
          operation: {
            type: "string",
            enum: [
              "fetch",
              "pull",
              "add",
              "commit",
              "push",
              "push_tag",
              "checkout",
              "create_branch",
              "delete_branch",
              "merge",
              "rebase",
              "reset",
              "revert",
              "cherry_pick",
              "abort",
              "restore",
              "remove",
              "move",
              "stash",
              "tag",
              "delete_tag",
              "delete_remote_tag",
              "clean",
            ],
          },
          paths: { type: "array", items: { type: "string" } },
          message: { type: "string", maxLength: 10000 },
          branch: { type: "string" },
          ref: { type: "string" },
          tag: { type: "string" },
          mode: { type: "string", enum: ["soft", "mixed", "hard"] },
          source: { type: "string" },
          destination: { type: "string" },
          abortOperation: {
            type: "string",
            enum: ["merge", "rebase", "cherry_pick"],
          },
          stashAction: {
            type: "string",
            enum: ["list", "push", "apply", "pop", "drop"],
          },
          stashRef: { type: "string" },
          staged: { type: "boolean" },
          rebase: { type: "boolean" },
          force: { type: "boolean" },
          forceWithLease: { type: "boolean" },
          includeIgnored: { type: "boolean" },
          includeUntracked: { type: "boolean" },
          recursive: { type: "boolean" },
          confirm: confirmedMutation,
          maxCount: { type: "integer", minimum: 1, maximum: 200 },
          timeoutMs: { type: "integer", minimum: 1, maximum: 600000 },
        },
        required: ["organizationId", "repositoryKey", "operation", "confirm"],
        additionalProperties: false,
      },
      approvalPolicy: "ask",
      parallelSafe: false,
      async run(ctx) {
        const organizationId = requiredString(ctx.args.organizationId, "organizationId");
        const repositoryKey = requiredString(ctx.args.repositoryKey, "repositoryKey");
        return masterRequest(
          client,
          ctx,
          "POST",
          `/master-agent-access/organizations/${encodeURIComponent(organizationId)}/repositories/${encodeURIComponent(
            repositoryKey,
          )}/git`,
          masterGitBody(ctx.args),
        );
      },
    },
    {
      name: "vera_master_delegate_to_organization_agent",
      description:
        "Delegate a prompt to an approved organization agent through a new isolated Letta conversation. Requires delegation.use and human approval.",
      parameters: {
        type: "object",
        properties: {
          ...organizationAgentFields,
          description: { type: "string", minLength: 1, maxLength: 120 },
          prompt: { type: "string", minLength: 1, maxLength: 500000 },
          confirm: confirmedMutation,
        },
        required: ["organizationId", "agentId", "description", "prompt", "confirm"],
        additionalProperties: false,
      },
      approvalPolicy: "ask",
      parallelSafe: false,
      async run(ctx) {
        const organizationId = requiredString(ctx.args.organizationId, "organizationId");
        return masterRequest(
          client,
          ctx,
          "POST",
          `/master-agent-access/organizations/${encodeURIComponent(organizationId)}/delegations`,
          {
            agentId: requiredString(ctx.args.agentId, "agentId"),
            description: requiredString(ctx.args.description, "description"),
            prompt: requiredString(ctx.args.prompt, "prompt"),
            confirm: ctx.args.confirm === true,
          },
        );
      },
    },
  ];

  for (const definition of masterAgentTools) {
    disposers.push(
      letta.tools.register({
        ...definition,
        isEnabled: isEnrolledMasterRuntime,
        async run(ctx) {
          try {
            return await definition.run(ctx);
          } catch (error) {
            return toolError(error);
          }
        },
      }),
    );
  }

  return disposers;
}
