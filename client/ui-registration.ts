import { settingsRpc } from "@getpaseo/plugin";
import type { PluginAgentCommandContext, PluginClientContext } from "@getpaseo/plugin/client";
import { btwAsk } from "../shared/contracts";
import { btwSettingsDefinition, btwUiLanguageSchema } from "../shared/settings";
import { getMessages, messages } from "./messages";
import { BtwPanel } from "./panel";
import { BtwSettingsScreen } from "./settings";

const settingsRead = settingsRpc(btwSettingsDefinition.id).read;

async function readCommandMessages(rpc: PluginAgentCommandContext["rpc"]): Promise<typeof messages> {
  try {
    const state = await rpc(settingsRead, {});
    if (state.status === "ready" && state.values && typeof state.values === "object" && "uiLanguage" in state.values) {
      const parsed = btwUiLanguageSchema.safeParse(state.values.uiLanguage);
      if (parsed.success) return getMessages(parsed.data);
    }
  } catch {
    // An unavailable settings read should not block a slash command.
  }
  return messages;
}

/**
 * Registers every client contribution. Persistent labels use message
 * references, so the host resolves them in the app's language and re-renders
 * them live when the language changes — no re-registration needed. Transient
 * text inside callbacks resolves at invocation time, with the Sidechat preference where applicable.
 */
export function registerUi(context: PluginClientContext): () => void {
  const cleanups: Array<() => void> = [];

  cleanups.push(
    context.addAgentPanel({
      id: "sidechat",
      title: messages.message("panel.title"),
      icon: "MessageCircleQuestion",
      locations: ["explorer"],
      Component: BtwPanel,
    }),
  );

  cleanups.push(
    context.addSlashCommand({
      name: "btw",
      description: messages.message("commands.btwDescription"),
      argumentHint: messages.message("commands.btwArgumentHint"),
      context: "agent",
      async onSubmit({ args, agent, rpc, openPanel }) {
        const question = args.trim();
        if (!question) {
          throw new Error(context.i18n.t(await readCommandMessages(rpc), "commands.btwUsage"));
        }
        await rpc(btwAsk, { agentId: agent.id, question, locale: context.i18n.locale });
        openPanel("sidechat", { location: "explorer" });
      },
    }),
  );

  cleanups.push(
    context.addSlashCommand({
      name: "side",
      description: messages.message("commands.sideDescription"),
      argumentHint: messages.message("commands.sideArgumentHint"),
      context: "agent",
      async onSubmit({ args, agent, rpc, openPanel }) {
        const question = args.trim();
        const commandMessages = await readCommandMessages(rpc);
        if (!question) {
          throw new Error(context.i18n.t(commandMessages, "commands.sideUsage"));
        }
        await rpc(btwAsk, {
          agentId: agent.id,
          question,
          mode: "work",
          locale: context.i18n.locale,
          workTitlePrefix: context.i18n.t(commandMessages, "commands.workTitlePrefix"),
        });
        openPanel("sidechat", { location: "explorer" });
      },
    }),
  );

  cleanups.push(
    context.addSlashCommand({
      name: "fork",
      description: messages.message("commands.forkDescription"),
      argumentHint: messages.message("commands.forkArgumentHint"),
      context: "agent",
      async onSubmit({ args, agent, paseo, rpc }) {
        const commandMessages = await readCommandMessages(rpc);
        const title = agent.title ?? agent.id;
        const page = await paseo.agents
          .ref(agent.id)
          .timeline.refetch({ direction: "tail", limit: 200, projection: "canonical" });
        const lines: string[] = [context.i18n.t(commandMessages, "commands.forkIntro", { title })];
        const userPrefix = context.i18n.t(commandMessages, "commands.forkUserPrefix");
        const assistantPrefix = context.i18n.t(commandMessages, "commands.forkAssistantPrefix");
        for (const entry of page.entries) {
          const item = entry.item;
          if (item.type === "user_message") {
            lines.push(`${userPrefix}: ${item.text}`);
          } else if (item.type === "assistant_message") {
            lines.push(`${assistantPrefix}: ${item.text}`);
          }
        }
        await paseo.workspaces.ref(agent.workspaceId).agents.create({
          config: {
            provider: agent.model ? `${agent.provider}/${agent.model}` : agent.provider,
          },
          title: context.i18n.t(commandMessages, "commands.forkTitle", { title }),
          prompt: args.trim() || undefined,
          attachments: [
            {
              type: "text",
              mimeType: "text/plain",
              title: context.i18n.t(commandMessages, "commands.forkTranscriptTitle", { title }),
              text: lines.join("\n\n"),
            },
          ],
        });
      },
    }),
  );

  cleanups.push(
    context.addCommandCenterItem({
      id: "open-btw",
      title: messages.message("commands.openPanel"),
      icon: "MessageCircleQuestion",
      keywords: [
        "btw", "side", "sidechat", "ask",
        "旁路", "侧聊",
        "사이드 채팅",
      ],
      context: "agent",
      onSelect({ openPanel }) {
        openPanel("sidechat", { location: "explorer" });
      },
    }),
  );

  cleanups.push(
    context.addCommandCenterItem({
      id: "open-btw-settings",
      title: messages.message("commands.openSettings"),
      icon: "Settings2",
      keywords: [
        "btw", "sidechat", "settings",
        "设置", "回收",
        "사이드 채팅 설정",
      ],
      context: "global",
      onSelect({ openSettings }) {
        openSettings("settings");
      },
    }),
  );

  cleanups.push(
    context.addSettingsScreen({
      id: "settings",
      title: messages.message("panel.title"),
      icon: "Settings2",
      Component: BtwSettingsScreen,
    }),
  );

  return () => {
    for (const dispose of cleanups) dispose();
  };
}
