// Verifies that every locale catalog has the same keys and interpolation
// tokens as English, plus the Korean slash-command placeholders.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const localesDir = new URL("../client/locales/", import.meta.url);
const locales = Object.fromEntries(
  ["en", "zh-CN", "ko"].map((name) => [
    name,
    JSON.parse(readFileSync(new URL(`${name}.json`, localesDir), "utf8")),
  ]),
);

function flatten(value, path = []) {
  if (value !== null && typeof value === "object" && !Array.isArray(value)) {
    const entries = Object.entries(value);
    assert.ok(entries.length > 0, `${path.join(".")}: empty translation group`);
    return entries.flatMap(([key, child]) => {
      assert.ok(key && !key.includes("."), `Invalid translation key: ${[...path, key].join(".")}`);
      return flatten(child, [...path, key]);
    });
  }
  assert.ok(typeof value === "string" && value.trim(), `${path.join(".")}: expected nonempty string`);
  return [[path.join("."), value]];
}

function tokens(text) {
  return [...text.matchAll(/\{\{([^}]*)\}\}/g)].map((match) => match[1].trim()).sort();
}

const english = new Map(flatten(locales.en));
for (const [name, catalog] of Object.entries(locales)) {
  const leaves = new Map(flatten(catalog));
  assert.deepEqual([...leaves.keys()].sort(), [...english.keys()].sort(), `${name}: keys differ from en`);
  for (const [key, text] of leaves) {
    assert.deepEqual(tokens(text), tokens(english.get(key)), `${name}: ${key} interpolation tokens differ from en`);
  }
}

const { commands } = locales.ko;
assert.equal(commands.btwArgumentHint, "<질문>");
assert.equal(commands.sideArgumentHint, "<작업>");
assert.equal(commands.forkArgumentHint, "[첫 메시지]");
assert.ok(commands.btwUsage.includes("/btw <질문>"), "ko btwUsage placeholder");
assert.ok(commands.sideUsage.includes("/side <작업>"), "ko sideUsage placeholder");
assert.ok(commands.forkUsage.includes("/fork [첫 메시지]"), "ko forkUsage placeholder");

console.log(`locale check ok (${english.size} keys, ${Object.keys(locales).join(", ")})`);
