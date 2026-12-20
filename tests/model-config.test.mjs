// Run with Node 22.18+ using node --test tests/model-config.test.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { modelConfig } from "../shared/model-config.ts";

const main = {
  provider: "example",
  cwd: "/project",
  model: "large",
  thinkingOptionId: "high",
  effectiveThinkingOptionId: "medium",
  currentModeId: "full-access",
  options: { speed: "normal", plan: false },
};
const providers = {
  async listModels() {
    return {
      models: [
        { id: "large", thinkingOptions: [{ id: "high" }, { id: "medium" }] },
        { id: "small", thinkingOptions: [{ id: "low" }], defaultThinkingOptionId: "low" },
      ],
    };
  },
  async listControls({ provider }) {
    const controls = [{ type: "toggle", key: "plan" }];
    if (provider === "example/large") {
      controls.push({ type: "select", key: "speed", choices: [{ value: "normal" }, { value: "fast" }] });
    }
    return { controls };
  },
};

test("new chats copy explicit settings once without inheriting permissions", async () => {
  const config = await modelConfig({ providers: {} }, main);
  assert.deepEqual(config, {
    provider: "example/large",
    thinkingOptionId: "high",
    options: { speed: "normal", plan: false },
  });
  assert.notEqual(config.options, main.options);
});

test("use the effective effort, then the runtime effort, when no preference is set", async () => {
  const source = { ...main, thinkingOptionId: null, runtimeInfo: { thinkingOptionId: "low" } };
  assert.equal((await modelConfig({ providers }, source)).thinkingOptionId, "medium");
  source.effectiveThinkingOptionId = null;
  assert.equal((await modelConfig({ providers }, source)).thinkingOptionId, "low");
});

test("a provider without explicit settings still uses its defaults", async () => {
  const source = { provider: "example", cwd: "/project", model: null };
  assert.deepEqual(await modelConfig({ providers }, source), { provider: "example" });
});

test("side overrides keep untouched settings and leave the main session unchanged", async () => {
  const config = await modelConfig({ providers }, main, main.model, {
    thinkingOptionId: "medium",
    options: { speed: "fast" },
  });
  assert.equal(config.thinkingOptionId, "medium");
  assert.deepEqual(config.options, { speed: "fast", plan: false });
  assert.equal(main.options.speed, "normal");
  assert.equal(main.thinkingOptionId, "high");
});

test("changing models retains only compatible controls and effort", async () => {
  assert.deepEqual(await modelConfig({ providers }, main, "small"), {
    provider: "example/small",
    thinkingOptionId: "low",
    options: { plan: false },
  });
});

test("unsupported explicit overrides are rejected", async () => {
  for (const draft of [
    { thinkingOptionId: "invalid" },
    { options: { speed: "invalid" } },
    { options: { plan: "true" } },
    { options: { unknown: true } },
  ]) {
    await assert.rejects(modelConfig({ providers }, main, main.model, draft), /SIDECHAT_INVALID_OPTION/);
  }
});
