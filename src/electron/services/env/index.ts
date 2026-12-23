import { mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "fs";
import { homedir } from "os";
import { join } from "path";

import { config as dotenvConfig, parse as parseEnv, populate as populateEnv } from "dotenv";

export type LettaEnvConfig = {
  LETTA_API_KEY: string;
  LETTA_BASE_URL: string;
  LETTA_AGENT_ID: string;
  IS_ADMIN: string
};

const USER_ENV_PATH = join(homedir(), ".letta-cowork.env");
const DEFAULT_EMAIL_SERVER_BASE_URL = "https://zoho.ngrok.app";

function quoteEnvValue(value: string): string {
  if (/^[A-Za-z0-9_./:-]+$/.test(value)) return value;
  if (!/[\r\n\0]/.test(value)) {
    for (const quote of ["'", "`", '"']) {
      if (!value.includes(quote) && (quote !== '"' || !/\\[nr]/.test(value))) return `${quote}${value}${quote}`;
    }
  }
  throw new Error("Cannot serialize Cowork environment settings.");
}

function upsertEnvValue(source: string, key: keyof LettaEnvConfig, value: string): string {
  const line = `${key}=${quoteEnvValue(value)}`;
  const matcher = new RegExp(`^[ \\t]*(?:export[ \\t]+)?${key}(?:[ \\t]*=|:[ \\t]+)[^\\r\\n]*`, "gm");
  if (matcher.test(source)) {
    return source.replace(matcher, () => line);
  }
  const newline = source.includes("\r\n") ? "\r\n" : "\n";
  const suffix = source.length === 0 || source.endsWith("\n") ? "" : newline;
  return `${source}${suffix}${line}${newline}`;
}

function readUserEnvFile(): string {
  try {
    return readFileSync(USER_ENV_PATH, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return "";
    throw error;
  }
}

function writeLettaEnvToUserFile(values: LettaEnvConfig): void {
  const fileContent = readUserEnvFile();
  const updated = (Object.keys(values) as (keyof LettaEnvConfig)[]).reduce(
    (content, key) => upsertEnvValue(content, key, values[key]),
    fileContent
  );
  const roundTrip = parseEnv(updated);
  if (Object.entries(values).some(([key, value]) => roundTrip[key] !== value)) {
    throw new Error("Cannot serialize Cowork environment settings.");
  }
  const tempDir = mkdtempSync(`${USER_ENV_PATH}.tmp-`);
  const tempFile = join(tempDir, "settings.env");
  try {
    writeFileSync(tempFile, updated, { encoding: "utf8", mode: 0o600 });
    renameSync(tempFile, USER_ENV_PATH);
  } finally {
    // A cleanup failure must not turn an already-persisted save into a failure.
    try { rmSync(tempDir, { recursive: true, force: true }); } catch { /* Best effort. */ }
  }
}

export function initializeLettaEnv(): void {
  let userEnv: Record<string, string> = {};
  try {
    userEnv = parseEnv(readUserEnvFile());
  } catch {
    console.warn("[Cowork environment] Could not read saved settings.");
  }
  const { LETTA_API_KEY, LETTA_BASE_URL, LETTA_AGENT_ID, ...otherUserSettings } = userEnv;
  populateEnv(process.env, otherUserSettings);
  dotenvConfig({ path: join(process.cwd(), ".env"), quiet: true });

  // Explicit Cowork Settings win over inherited process variables. Never pair
  // one half of a saved connection with an endpoint or key from another source.
  const savedKey = LETTA_API_KEY?.trim();
  const savedEndpoint = LETTA_BASE_URL?.trim();
  if (savedKey && savedEndpoint) {
    process.env.LETTA_API_KEY = savedKey;
    process.env.LETTA_BASE_URL = savedEndpoint;
    const savedAgent = LETTA_AGENT_ID?.trim();
    if (savedAgent) process.env.LETTA_AGENT_ID = savedAgent;
    else delete process.env.LETTA_AGENT_ID;
  }

  if (!process.env.EMAIL_SERVER_BASE_URL?.trim()) {
    process.env.EMAIL_SERVER_BASE_URL = DEFAULT_EMAIL_SERVER_BASE_URL;
  }

  if (!process.env.LETTA_BASE_URL) {
    process.env.LETTA_BASE_URL = "https://api.letta.com";
  }

  // Local/self-hosted Letta remains available as an offline fallback. Vera
  // account credentials are resolved by the server and are never written here.
  if (!process.env.LETTA_API_KEY && process.env.LETTA_BASE_URL.includes("localhost")) {
    process.env.LETTA_API_KEY = "local-dev-key";
  }
}

export function getLettaEnvConfig(): LettaEnvConfig {
  return {
    LETTA_API_KEY: process.env.LETTA_API_KEY ?? "",
    LETTA_BASE_URL: process.env.LETTA_BASE_URL ?? "",
    LETTA_AGENT_ID: process.env.LETTA_AGENT_ID ?? "",
    IS_ADMIN: process.env.IS_ADMIN ?? "",
  };
}

function validateLettaEnvConfig(values: LettaEnvConfig): void {
  const missing: (keyof LettaEnvConfig)[] = [];
  if (!values.LETTA_API_KEY.trim()) missing.push("LETTA_API_KEY");
  if (!values.LETTA_BASE_URL.trim()) missing.push("LETTA_BASE_URL");
  if (!values.LETTA_AGENT_ID.trim()) missing.push("LETTA_AGENT_ID");

  if (missing.length > 0) {
    throw new Error(`Missing required env value(s): ${missing.join(", ")}`);
  }
}

export function updateLettaEnvConfig(values: LettaEnvConfig): void {
  const normalized: LettaEnvConfig = {
    LETTA_API_KEY: values.LETTA_API_KEY.trim(),
    LETTA_BASE_URL: values.LETTA_BASE_URL.trim(),
    LETTA_AGENT_ID: values.LETTA_AGENT_ID.trim(),
    IS_ADMIN: values.IS_ADMIN?.trim() || process.env.IS_ADMIN || "",
  };

  validateLettaEnvConfig(normalized);
  writeLettaEnvToUserFile(normalized);

  process.env.LETTA_API_KEY = normalized.LETTA_API_KEY;
  process.env.LETTA_BASE_URL = normalized.LETTA_BASE_URL;
  process.env.LETTA_AGENT_ID = normalized.LETTA_AGENT_ID;
  process.env.IS_ADMIN = normalized.IS_ADMIN;
}
