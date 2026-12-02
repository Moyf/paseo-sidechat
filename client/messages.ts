import { defineTranslations } from "@getpaseo/plugin/client";
import en from "./locales/en.json";
import es from "./locales/es.json";
import zhCN from "./locales/zh-CN.json";

/**
 * Plugin translations: labels follow the app's language and update mounted UI
 * live when it changes. English is the fallback resource.
 */
export const messages = defineTranslations({ resources: { en, es, "zh-CN": zhCN } });
