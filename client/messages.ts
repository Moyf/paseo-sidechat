import { defineTranslations } from "@getpaseo/plugin/client";
import type { BtwUiLanguage } from "../shared/settings";
import en from "./locales/en.json";
import ko from "./locales/ko.json";
import zhCN from "./locales/zh-CN.json";

export const messages = defineTranslations({ resources: { en, "zh-CN": zhCN, ko } });

// The SDK's fallback is en, so these bundles resolve independently of the host locale.
const fixedMessages = {
  en: defineTranslations({ resources: { en } }),
  "zh-CN": defineTranslations({ resources: { en: zhCN } }),
};

export function getMessages(preference: BtwUiLanguage): typeof messages {
  return preference === "auto" ? messages : fixedMessages[preference];
}
