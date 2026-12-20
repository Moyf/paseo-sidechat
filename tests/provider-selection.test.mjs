import assert from "node:assert/strict";
import test from "node:test";
import { sideSource, findModel } from "../shared/provider-selection.ts";
import { resolvePermissionMode } from "../shared/permission-mode.ts";
import { modelConfig } from "../shared/model-config.ts";

const original = {
  cwd: "/project", provider: "one", model: "common", options: { auto: true },
  currentModeId: "unattended", thinkingOptionId: "high", runtimeInfo: { model: "other" },
};
const target = { provider: "two", enabled: true, status: "ready", models: [
  { id: "common", aliases: ["old"] },
  { id: "family/small", isDefault: true, defaultThinkingOptionId: "low",
    thinkingOptions: [{ id: "low" }, { id: "deep" }] },
  { id: "internal", isSelectable: false },
] };
const catalog = {
  snapshot: async ({ cwd }) => {
    assert.equal(cwd, original.cwd);
    return { entries: [target] };
  },
  listModels: async (provider, { cwd }) => {
    assert.equal(cwd, original.cwd);
    assert.equal(provider, "two");
    return { models: target.models };
  },
  listControls: async ({ provider, thinkingOptionId, modeId, cwd }) => {
    assert.equal(provider, "two/family/small");
    assert.equal(thinkingOptionId, "deep");
    assert.equal(modeId, "manual");
    assert.equal(cwd, original.cwd);
    return { controls: [{ type: "toggle", key: "review" }] };
  },
};

test("an untouched draft can inherit during catalog downtime", async () => {
  const { source, model } = await sideSource({}, original);
  assert.equal(source, original);
  assert.equal(model, "common");
  assert.equal((await sideSource({}, { ...original, model: null })).model, "other");
});

test("different providers with the same model do not share options, effort or permissions", async () => {
  const { source, model } = await sideSource(catalog, original, "two", "common");
  assert.deepEqual(await modelConfig({ providers: catalog }, source, model), { provider: "two/common" });
  assert.equal(await resolvePermissionMode(catalog, source), undefined);
});

test("choose the target default and preserve model IDs with slashes", async () => {
  const { source, model } = await sideSource(catalog, original, "two");
  assert.deepEqual(await modelConfig({ providers: catalog }, source, model), {
    provider: "two/family/small", thinkingOptionId: "low",
  });
  assert.deepEqual(await modelConfig({ providers: catalog }, source, model, {
    provider: "two", modeId: "manual", thinkingOptionId: "deep", options: { review: false },
  }), { provider: "two/family/small", thinkingOptionId: "deep", options: { review: false } });
});

test("resolve aliases, avoid disabled models and honor the exact selectable id first", async () => {
  assert.equal((await sideSource(catalog, original, "two", "old")).model, "common");
  assert.equal(findModel([...target.models, { id: "old" }], "old").id, "old");
  for (const id of ["internal", "missing"]) {
    await assert.rejects(sideSource(catalog, original, "two", id), /SIDECHAT_INVALID_OPTION/);
  }
});

test("a disabled, unavailable, missing or failed provider never falls back to the parent", async () => {
  for (const patch of [{ enabled: false }, { status: "loading" }, { status: "error" },
    { status: "unavailable" }, { provider: "unknown" }]) {
    const snapshot = async () => ({ entries: [{ ...target, ...patch }] });
    await assert.rejects(sideSource({ snapshot }, original, "two"), /SIDECHAT_INVALID_PROVIDER/);
  }
  await assert.rejects(sideSource({ snapshot: async () => { throw Error("offline"); } }, original, "two"),
    /SIDECHAT_INVALID_PROVIDER/);
});

test("resolve lazy catalogs and never submit bare provider IDs to the SDK", async () => {
  const snapshot = async () => ({ entries: [{ ...target, models: undefined }] });
  assert.equal((await sideSource({ ...catalog, snapshot }, original, "two")).model, "family/small");
  const empty = { snapshot, listModels: async () => ({ models: [] }) };
  await assert.rejects(sideSource(empty, original, "two"), /SIDECHAT_NO_MODEL/);
  const missing = { ...original, model: null, runtimeInfo: null };
  const { source, model } = await sideSource({ listModels: async () => ({ models: target.models }) }, missing);
  assert.equal(model, "family/small");
  assert.equal(source.thinkingOptionId, "high");
  assert.equal((await modelConfig({ providers: {} }, source, model)).provider, "one/family/small");
  await assert.rejects(sideSource({ snapshot, listModels: async () => ({ error: "offline" }) }, original, "two"),
    /SIDECHAT_INVALID_PROVIDER/);
});
