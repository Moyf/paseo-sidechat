import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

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
  migrate: (values) => {
    if (typeof values !== "object" || values === null || Array.isArray(values)) return values;
    const { language: _l, headingColor: _h, boldColor: _b, highlightColor: _hl, highlightBgColor: _bg, ...rest } =
      values as Record<string, unknown>;
    return rest;
  },
});

export type BtwSettings = z.infer<typeof btwSettingsDefinition.schema>;
