// Run with Node 22.18+ using node --test tests/*.test.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { resolvePermissionMode } from "../shared/permission-mode.ts";
import { modelConfig } from "../shared/model-config.ts";

const main = { provider: "codex", model: "example", cwd: "/project", currentModeId: "full-access" };
const modes = [
  { id: "plan", colorTier: "planning" },
  { id: "read-only" },
  { id: "auto", label: "Default Permissions" },
  { id: "auto-review", label: "Auto-review" },
  { id: "full-access", label: "Full Access", isUnattended: true },
];
const catalog = {
  async listModes(provider, options) {
    assert.equal(provider, main.provider);
    assert.equal(options.cwd, main.cwd);
    return { modes };
  },
};

test("new side chats inherit the exact main mode even when a more restrictive preset exists", async () => {
  for (const { id } of modes) {
    assert.equal(await resolvePermissionMode(catalog, { ...main, currentModeId: id }), id);
  }
  assert.equal(await resolvePermissionMode({}, { ...main, provider: "custom", currentModeId: "custom-mode" }), "custom-mode");
  assert.equal(await resolvePermissionMode(catalog, { ...main, currentModeId: null }), undefined);
});

test("explicit choices override the main mode and resetting returns to inheritance", async () => {
  assert.equal(await resolvePermissionMode(catalog, main, "read-only"), "read-only");
  assert.equal(await resolvePermissionMode(catalog, main, "auto-review"), "auto-review");
  assert.equal(await resolvePermissionMode(catalog, main), "full-access");
  assert.equal(main.currentModeId, "full-access");
});

test("an unknown choice or missing catalog never silently falls back to broader permissions", async () => {
  const offline = { async listModes() { throw new Error("offline"); } };
  await assert.rejects(resolvePermissionMode(catalog, main, "unknown"), /SIDECHAT_INVALID_MODE/);
  await assert.rejects(resolvePermissionMode(offline, main, "auto"), /SIDECHAT_INVALID_MODE/);
  assert.equal(await resolvePermissionMode(offline, main), "full-access");
});

test("model overrides respect the selected permission mode and exclude raw Codex policies", async () => {
  const providers = {
    async listControls(input) {
      assert.equal(input.modeId, "auto-review");
      return { controls: [{ type: "toggle", key: "plan_mode" }] };
    },
  };
  const options = {
    service_tier: "default", sandbox_mode: "danger-full-access", approval_policy: "never",
    sandbox_workspace_write: { network_access: true },
  };
  const config = await modelConfig({ providers }, { ...main, options }, main.model,
    { modeId: "auto-review", options: { plan_mode: true } });
  assert.deepEqual(config.options, { service_tier: "default", plan_mode: true });
  assert.equal(options.approval_policy, "never");
});
