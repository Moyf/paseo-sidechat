import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

export const colorModeSchema = z.enum(["default", "accent", "muted", "success", "warning", "danger"]);
export type ColorMode = z.infer<typeof colorModeSchema>;

export const btwUiLanguageSchema = z.enum(["auto", "en", "zh-CN"]);
export type BtwUiLanguage = z.infer<typeof btwUiLanguageSchema>;

export const btwSettingsDefinition = defineSettings({
  id: "btw-settings",
  scope: "host",
  version: 9,
  schema: z.object({
    uiLanguage: btwUiLanguageSchema.default("auto").catch("auto"),
    autoArchive: z.boolean().default(false),
    idleMinutes: z.number().int().min(1).max(1440).default(10),
    contextMessages: z.number().int().min(1).max(50).default(8),
    attachToMain: z.boolean().default(true),
    useCustomMarkdown: z.boolean().default(false),
    headingColor: colorModeSchema.default("default"),
    boldColor: colorModeSchema.default("default"),
    highlightColor: colorModeSchema.default("default"),
    highlightBgColor: colorModeSchema.default("accent"),
  }),
  // Drop the pre-v7 language override; uiLanguage controls plugin text only.
  migrate: (values) => {
    if (typeof values === "object" && values !== null && !Array.isArray(values) && "language" in values) {
      const { language: _dropped, ...rest } = values as Record<string, unknown>;
      return rest;
    }
    return values;
  },
});

export type BtwSettings = z.infer<typeof btwSettingsDefinition.schema>;
