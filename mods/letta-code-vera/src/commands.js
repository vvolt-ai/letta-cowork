import { VeraApiError } from "./client.js";
import { runtimeAgentId } from "./master-identity.js";

function output(text, success = true) {
  return { type: "output", output: text, success };
}

function displayName(value) {
  if (!value || typeof value !== "object") return null;
  return (
    value.name ||
    [value.firstName, value.lastName].filter(Boolean).join(" ") ||
    value.email ||
    null
  );
}

function errorText(error) {
  if (error instanceof VeraApiError && error.status) {
    return `Vera returned HTTP ${error.status}: ${error.message}`;
  }
  return error instanceof Error ? error.message : String(error);
}

function catalogCount({ tools, coverage }) {
  return `${tools.length}${coverage === "partial" ? " (partial catalog)" : ""}`;
}

async function connectionSummary(client) {
  const [state, connection] = await Promise.all([
    client.getState(),
    client.getConnectionInfo(),
  ]);
  if (!connection.connected) {
    const pending = connection.pendingEmail
      ? `\nOTP pending for: ${connection.pendingEmail}`
      : "";
    return `Vera is not connected.\nServer: ${connection.serverUrl}${pending}`;
  }

  const [profile, tools, channels] = await Promise.allSettled([
    client.getProfile(),
    client.listMcpCatalog(),
    client.listChannels(),
  ]);

  const user =
    profile.status === "fulfilled"
      ? displayName(profile.value)
      : displayName(state.auth?.user);
  const organization =
    profile.status === "fulfilled"
      ? profile.value?.currentOrganization?.organization?.name ||
        profile.value?.currentOrganization?.name
      : state.auth?.currentOrganization?.organization?.name ||
        state.auth?.currentOrganization?.name;

  return [
    "Vera is connected.",
    `Authentication: ${
      connection.source === "cowork"
        ? "Cowork session"
        : connection.source === "browser-oauth"
          ? "Browser OAuth"
          : "Letta Code OTP session"
    }`,
    `Server: ${connection.serverUrl}`,
    `User: ${user || "authenticated user"}`,
    `Organization: ${organization || "current organization"}`,
    `MCP tools: ${tools.status === "fulfilled" ? catalogCount(tools.value) : "unavailable"}`,
    `Channels: ${channels.status === "fulfilled" ? channels.value.length : "unavailable"}`,
  ].join("\n");
}

function parseConnectArguments(argv) {
  const values = [...argv];
  let serverUrl = null;

  if (values[0] === "--server") {
    values.shift();
    serverUrl = values.shift() || null;
  } else if (/^https?:\/\//i.test(values[0] || "")) {
    serverUrl = values.shift();
  }

  return { serverUrl, credential: values.shift() || null, extra: values };
}

export function registerCommands(letta, client) {
  if (!letta.capabilities.commands) return [];

  const disposers = [];

  disposers.push(
    letta.commands.register({
      id: "vera-connect",
      description: "Connect Letta Code to all available Vera MCP tools using browser OAuth.",
      args: "[--server <url>] [browser|email|otp]",
      showInTranscript: false,
      async run(context) {
        try {
          const { serverUrl, credential, extra } = parseConnectArguments(
            context.argv,
          );
          if (extra.length > 0) {
            return output("Too many arguments. Run /vera-connect for usage.", false);
          }

          if (serverUrl) await client.setServerUrl(serverUrl);
          const state = await client.getState();
          const connection = await client.getConnectionInfo();

          if (!credential && connection.connected) {
            return output(await connectionSummary(client));
          }
          if (!credential && state.pendingEmail) {
            return output(
              `An OTP was sent to ${state.pendingEmail}.\n` +
                "Enter it with: /vera-connect <six-digit-otp>\n" +
                "This command is excluded from the conversation transcript.",
            );
          }
          if (!credential || credential.toLowerCase() === "browser") {
            const auth = await client.connectInBrowser(context.signal);
            const [tools, channels] = await Promise.all([
              client.listMcpCatalog(context.signal),
              client.listChannels(),
            ]);
            return output(
              [
                "Connected to Vera through browser OAuth.",
                `OAuth scope: ${auth.scope || "vera:mcp"}`,
                `MCP tools available: ${catalogCount(tools)}`,
                `Channels available: ${channels.length}`,
              ].join("\n"),
            );
          }

          if (/^\d{6}$/.test(credential)) {
            const auth = await client.verifyOtp(credential);
            const [tools, channels] = await Promise.all([
              client.listMcpCatalog(context.signal),
              client.listChannels(),
            ]);
            return output(
              [
                "Connected to Vera.",
                `User: ${displayName(auth.user) || "authenticated user"}`,
                `MCP tools available: ${catalogCount(tools)}`,
                `Channels available: ${channels.length}`,
              ].join("\n"),
            );
          }

          if (/^\S+@\S+\.\S+$/.test(credential)) {
            const result = await client.requestOtp(credential);
            return output(
              [
                `Vera accepted the OTP request for ${result.email}.`,
                result.message ||
                  "For security, this response does not confirm account status or email delivery.",
                "If the account is active and mail delivery is configured, enter the received code with:",
                "  /vera-connect <six-digit-otp>",
                "The command is excluded from the conversation transcript.",
              ].join("\n"),
            );
          }

          return output(
            "Expected browser, an email address, or a six-digit OTP. Run /vera-connect for browser authentication.",
            false,
          );
        } catch (error) {
          return output(`Vera connection failed: ${errorText(error)}`, false);
        }
      },
    }),
  );

  disposers.push(
    letta.commands.register({
      id: "vera-status",
      description: "Show Vera authentication and capability status.",
      showInTranscript: false,
      async run() {
        try {
          return output(await connectionSummary(client));
        } catch (error) {
          return output(`Unable to read Vera status: ${errorText(error)}`, false);
        }
      },
    }),
  );

  disposers.push(
    letta.commands.register({
      id: "vera-sync",
      description: "Refresh Vera authentication and capability counts.",
      showInTranscript: false,
      async run() {
        try {
          const [tools, channels] = await Promise.all([
            client.listMcpCatalog(),
            client.listChannels(),
          ]);
          return output(
            `Vera capabilities synchronized.\nMCP tools: ${catalogCount(tools)}\nChannels: ${channels.length}`,
          );
        } catch (error) {
          return output(`Vera synchronization failed: ${errorText(error)}`, false);
        }
      },
    }),
  );

  disposers.push(
    letta.commands.register({
      id: "vera-tools",
      description: "List MCP tool names currently available through Vera.",
      args: "[--offset <number>] [filter]",
      showInTranscript: false,
      async run(context) {
        try {
          const argv = [...context.argv];
          let offset = 0;
          if (argv[0] === "--offset") {
            argv.shift();
            offset = Number(argv.shift());
            if (!Number.isSafeInteger(offset) || offset < 0) return output("Offset must be a non-negative integer.", false);
          }
          const filter = argv.join(" ").toLowerCase();
          const catalog = await client.listMcpCatalog(context.signal);
          const tools = catalog.tools.filter((tool) => {
            if (!filter) return true;
            return `${tool.name || ""} ${tool.description || ""}`
              .toLowerCase()
              .includes(filter);
          });
          const page = tools.slice(offset, offset + 100);
          const nextOffset = offset + page.length;
          return output(
            [
              `${tools.length} matching Vera MCP tools${catalog.coverage === "partial" ? " (partial catalog)" : ""}.`,
              ...page.map((tool) => `- ${tool.name}`),
              ...(nextOffset < tools.length ? [`For more, use /vera-tools --offset ${nextOffset} with the same filter.`] : []),
            ].join("\n"),
          );
        } catch (error) {
          return output(`Unable to list Vera tools: ${errorText(error)}`, false);
        }
      },
    }),
  );

  disposers.push(
    letta.commands.register({
      id: "vera-disconnect",
      description: "Remove Letta Code-managed Vera credentials; Cowork sessions remain managed by Cowork.",
      showInTranscript: false,
      async run() {
        try {
          const result = await client.logout();
          if (result.coworkManaged) {
            return output(
              result.hadLocalAuth
                ? "Removed the Letta Code-managed Vera credentials. Cowork authentication remains active; log out in Cowork to disconnect it."
                : "Vera authentication is managed by Cowork. Log out in Cowork to disconnect it.",
            );
          }
          return output("Disconnected from Vera and removed local credentials.");
        } catch (error) {
          return output(
            `Local Vera credentials were removed. Server logout reported: ${errorText(error)}`,
          );
        }
      },
    }),
  );

  disposers.push(
    letta.commands.register({
      id: "vera-master-enroll",
      description:
        "Enroll this Letta Code installation for the active Master Clio agent.",
      args: "[device name]",
      showInTranscript: false,
      async run(context) {
        try {
          const agentId = runtimeAgentId(context);
          const deviceName = context.args.trim() || "Letta Code";
          const enrollment = await client.enrollMasterAgent(
            agentId,
            deviceName,
            context.signal,
          );
          return output(
            [
              "Master Clio installation enrolled.",
              `Agent: ${agentId}`,
              `Installation: ${enrollment.installationId}`,
              `Key fingerprint: ${enrollment.publicKeyFingerprint.slice(0, 16)}…`,
              "The private signing key remains in the protected local mod state.",
            ].join("\n"),
          );
        } catch (error) {
          return output(`Master Clio enrollment failed: ${errorText(error)}`, false);
        }
      },
    }),
  );

  disposers.push(
    letta.commands.register({
      id: "vera-master-status",
      description:
        "Show whether the active agent and this installation are authorized as Master Clio.",
      showInTranscript: false,
      async run(context) {
        try {
          const agentId = runtimeAgentId(context);
          const status = await client.getMasterStatus(agentId, context.signal);
          const enrollment = status.enrollment;
          return output(
            [
              `Runtime agent: ${agentId}`,
              `Local enrollment: ${enrollment?.installationId ? "present" : "not enrolled"}`,
              `Enrollment agent match: ${enrollment?.enrolledAgentId === agentId ? "yes" : "no"}`,
              `Vera assignment: ${status.remote?.assignmentEnabled ? "enabled" : "disabled"}`,
              `Registered installation: ${status.remote?.installationEnabled ? "enabled" : "disabled"}`,
              `Accessible organizations: ${status.remote?.organizationCount ?? 0}`,
            ].join("\n"),
          );
        } catch (error) {
          return output(`Unable to read Master Clio status: ${errorText(error)}`, false);
        }
      },
    }),
  );

  return disposers;
}
