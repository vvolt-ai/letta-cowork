import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const moduleUrl = new URL("../dist-electron/services/env/index.js", import.meta.url).href;
const saved = {
  LETTA_API_KEY: "fixture-$&-key",
  LETTA_BASE_URL: "https://saved.example.invalid",
  LETTA_AGENT_ID: "agent-saved",
};
const inherited = {
  LETTA_API_KEY: "fixture-stale-key",
  LETTA_BASE_URL: "https://stale.example.invalid",
  LETTA_AGENT_ID: "agent-stale",
};

function fixture(t) {
  const home = mkdtempSync(join(tmpdir(), "cowork-letta-env-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const cwd = join(home, "project");
  mkdirSync(cwd);
  const path = join(home, ".letta-cowork.env");
  const run = (body, env = {}) => execFileSync(process.execPath, ["--input-type=module", "-e", `
    import assert from "node:assert/strict";
    import { getLettaEnvConfig, initializeLettaEnv, updateLettaEnvConfig } from ${JSON.stringify(moduleUrl)};
    const saved = ${JSON.stringify(saved)};
    const inherited = ${JSON.stringify(inherited)};
    const connection = () => {
      const { LETTA_API_KEY, LETTA_BASE_URL, LETTA_AGENT_ID } = getLettaEnvConfig();
      return { LETTA_API_KEY, LETTA_BASE_URL, LETTA_AGENT_ID };
    };
    ${body}
  `], {
    cwd,
    env: { SystemRoot: process.env.SystemRoot, HOME: home, USERPROFILE: home, ...env },
    encoding: "utf8",
  });
  return { cwd, path, run };
}

test("a fresh Cowork process reloads the saved key, endpoint and agent over stale startup values", (t) => {
  const { cwd, path, run } = fixture(t);
  writeFileSync(join(cwd, ".env"), "LETTA_API_KEY=fixture-project\nLETTA_BASE_URL=https://project.example.invalid\n");
  writeFileSync(path, "EMAIL_SERVER_BASE_URL=https://mail.example.invalid\r\nLETTA_API_KEY=fixture-old\r\nexport LETTA_API_KEY=fixture-duplicate\r\n");
  run(`updateLettaEnvConfig(saved); assert.deepEqual(connection(), saved);`, inherited);
  const verify = `
    initializeLettaEnv();
    assert.deepEqual(connection(), saved);
    assert.equal(process.env.EMAIL_SERVER_BASE_URL, "https://mail.example.invalid");
    assert.equal(process.env.IS_ADMIN, "false");
  `;
  run(verify, { ...inherited, IS_ADMIN: "false" });
  run(verify, { ...inherited, LETTA_API_KEY: "", IS_ADMIN: "false" });
  assert.match(readFileSync(path, "utf8"), /^EMAIL_SERVER_BASE_URL=https:\/\/mail\.example\.invalid\r\n/);
});

test("no complete saved connection preserves environment fallback without mixing a saved half", (t) => {
  const { cwd, path, run } = fixture(t);
  run(`initializeLettaEnv(); assert.deepEqual(connection(), inherited);`, inherited);
  writeFileSync(path, "LETTA_BASE_URL=https://incomplete.example.invalid\nLETTA_AGENT_ID=agent-unrelated\n");
  run(`initializeLettaEnv(); assert.deepEqual(connection(), inherited);`, inherited);
  writeFileSync(join(cwd, ".env"), "LETTA_API_KEY=fixture-project\nLETTA_BASE_URL=https://project.example.invalid\n");
  writeFileSync(path, "LETTA_API_KEY=fixture-incomplete\n");
  run(`
    initializeLettaEnv();
    assert.deepEqual(connection(), {
      LETTA_API_KEY: "fixture-project", LETTA_BASE_URL: "https://project.example.invalid", LETTA_AGENT_ID: "",
    });
  `);
});

test("a failed save leaves the running Letta connection unchanged", (t) => {
  const { path, run } = fixture(t);
  mkdirSync(path); // A directory at the settings path prevents updating it.
  run(`assert.throws(() => updateLettaEnvConfig(saved)); assert.deepEqual(connection(), inherited);`, inherited);
});
