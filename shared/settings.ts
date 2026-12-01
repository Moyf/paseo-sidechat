import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

const DROPPED_KEYS = new Set([
  "language",
  "headingColor",
  "boldColor",
  "highlightColor",
  "highlightBgColor",
]);

export const btwSettingsDefinition = defineSettings({
  id: "btw-settings",
  scope: "host",
  version: 8,
  schema: z.object({
    autoArchive: z.boolean().default(false),
    idleMinutes: z.number().int().min(1).max(1440).default(10),
    contextMessages: z.number().int().min(1).max(50).default(8),
    attachToMain: z.boolean().default(true),
  }),
  // v7 dropped language; v8 dropped custom markdown colors after adopting host <Markdown>
  migrate: (values) => {
    if (typeof values !== "object" || values === null) return values;
    return Object.fromEntries(
      Object.entries(values as Record<string, unknown>).filter(([key]) => !DROPPED_KEYS.has(key)),
    );
  },
});

export type BtwSettings = z.infer<typeof btwSettingsDefinition.schema>;
