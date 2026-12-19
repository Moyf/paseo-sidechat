/**
 * Plain-text history of an agent timeline, shared by side questions (daemon) and /fork (app).
 *
 * Only structural types and pure functions live here, so both runtimes can import it, and a
 * timeline item kind from a newer Paseo release is skipped instead of breaking the build.
 */

export interface TimelineCursorLike {
  epoch: string;
  seq: number;
}

export interface TimelineEntryLike {
  item: { type: string };
  seqStart: number;
  seqEnd: number;
}

export interface TimelinePageLike {
  entries: ReadonlyArray<TimelineEntryLike>;
  epoch: string;
  startCursor: TimelineCursorLike | null;
  endCursor: TimelineCursorLike | null;
  hasOlder: boolean;
  reset?: boolean;
  staleCursor?: boolean;
  error?: string | null;
  agent?: { title?: string | null; status?: string } | null;
}

export interface TimelinePageRequest {
  direction: "tail" | "before";
  cursor?: TimelineCursorLike;
  limit: number;
}

export type TimelineRefetch = (request: TimelinePageRequest) => Promise<TimelinePageLike>;

export interface CollectOptions {
  /** Rows per page. */
  pageRows: number;
  /** Most pages to read, so a huge session stays bounded. */
  maxPages: number;
  /** Keep paging back until this many messages, and at least one user message, were read. */
  wantMessages: number;
  /** Read only what changed after this position (a thread's follow-up). */
  since?: TimelineCursorLike | null;
}

export interface CollectedHistory {
  /** Rows in timeline order. */
  entries: TimelineEntryLike[];
  /** History that matters exists before `entries` but was not read. */
  hasOlder: boolean;
  /** The newest position read; pass it as `since` to read only what is newer next time. */
  cursor: TimelineCursorLike | null;
  /** `since` was given and still valid, so `entries` only holds what changed after it. */
  incremental: boolean;
  title: string | null;
  status: string | null;
}

function countItems(entries: ReadonlyArray<TimelineEntryLike>, types: ReadonlyArray<string>): number {
  return entries.filter((entry) => types.includes(entry.item.type)).length;
}

const MESSAGE_TYPES = ["user_message", "assistant_message"];
const USER_TYPES = ["user_message"];

/**
 * Reads the timeline from the newest row backwards. A long agentic turn is mostly tool calls
 * and thinking, and a chatty agent writes many short replies, so a single tail page often holds
 * no user message at all; paging back until enough messages and at least one user message were
 * seen keeps the user's request in view.
 */
export async function collectHistory(
  refetch: TimelineRefetch,
  options: CollectOptions,
): Promise<CollectedHistory> {
  const tail = await refetch({ direction: "tail", limit: options.pageRows });
  if (tail.error) throw new Error(tail.error);
  // a cursor from another epoch (the timeline was replaced or rewound) cannot be compared
  const since = options.since && options.since.epoch === tail.epoch ? options.since : null;
  const reachedSince = (page: TimelinePageLike): boolean =>
    since !== null && (page.startCursor === null || page.startCursor.seq <= since.seq);

  let entries: TimelineEntryLike[] = [...tail.entries];
  let messages = countItems(entries, MESSAGE_TYPES);
  let users = countItems(entries, USER_TYPES);
  let page = tail;
  let pages = 1;
  let hasOlder = tail.hasOlder && !reachedSince(tail);
  while (
    hasOlder &&
    page.startCursor &&
    pages < options.maxPages &&
    (since !== null || messages < options.wantMessages || users === 0)
  ) {
    const older = await refetch({ direction: "before", cursor: page.startCursor, limit: options.pageRows });
    if (older.error || older.reset || older.staleCursor || older.epoch !== tail.epoch || older.entries.length === 0) {
      break;
    }
    entries = [...older.entries, ...entries];
    messages += countItems(older.entries, MESSAGE_TYPES);
    users += countItems(older.entries, USER_TYPES);
    page = older;
    pages += 1;
    hasOlder = older.hasOlder && !reachedSince(older);
  }
  if (since !== null) {
    // a tool call that started earlier and finished later counts as new
    entries = entries.filter((entry) => entry.seqEnd > since.seq);
  }
  return {
    entries,
    hasOlder,
    cursor: tail.endCursor ?? null,
    incremental: since !== null,
    title: tail.agent?.title ?? null,
    status: tail.agent?.status ?? null,
  };
}

export interface RenderOptions {
  /** Requests and replies shown in total, counted separately; older ones fill up to this. */
  maxMessages: number;
  maxMessageChars: number;
  /** Characters for messages older than the newest stretch; requests may take 60% first. */
  messageBudget: number;
  /** Characters for the newest stretch of history: messages, thinking, tool calls. */
  activityBudget: number;
  maxThoughtChars: number;
  maxOutputChars: number;
  /** History exists before the first entry. */
  hasOlder: boolean;
}

export interface RenderedHistory {
  /** Empty when the entries hold nothing worth showing. */
  text: string;
  messages: number;
  steps: number;
}

interface Line {
  kind: "message" | "step";
  text: string;
  /** The user's own message. Older ones are picked before agent replies and agent messages. */
  request?: boolean;
  todo?: boolean;
}

type Rec = Record<string, unknown>;

/** Bookkeeping tools whose effect the task list already shows. */
const QUIET_TOOLS = new Set(["ToolSearch", "TaskCreate", "TaskUpdate", "TaskGet", "TaskList", "TodoWrite", "TodoRead"]);

function rec(value: unknown): Rec {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Rec) : {};
}

function str(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function num(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function oneLine(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function clip(text: string, max: number): string {
  const clean = text.trim();
  return clean.length <= max ? clean : `${clean.slice(0, max)}…`;
}

/** Long output keeps its start and its end, where results and errors usually are. */
function clipMiddle(text: string, max: number): string {
  const clean = text.trim();
  if (clean.length <= max) return clean;
  const head = Math.floor(max / 3);
  return `${clean.slice(0, head)}\n…\n${clean.slice(clean.length - (max - head))}`;
}

function stringify(value: unknown): string {
  if (typeof value === "string") return value;
  if (value === undefined || value === null) return "";
  try {
    return JSON.stringify(value) ?? "";
  } catch {
    return "";
  }
}

function describeToolCall(item: Rec, options: RenderOptions): Line | null {
  const name = str(item.name) || "tool";
  const agentMessage = rec(item.agentMessage);
  if (str(agentMessage.event) === "message") {
    const sender = rec(agentMessage.sender);
    const from = str(sender.title) || str(sender.id) || "another agent";
    const text = str(agentMessage.text).trim();
    return text
      ? { kind: "message", text: `Message from agent "${from}": ${clip(text, options.maxMessageChars)}` }
      : null;
  }
  if (QUIET_TOOLS.has(name)) return null;

  const detail = rec(item.detail);
  let head: string;
  let body = "";
  let bodyLabel = "Output";
  switch (str(detail.type)) {
    case "shell": {
      const command = oneLine(str(detail.command));
      // still streaming its input
      if (!command) return null;
      head = `Ran: ${clip(command, 400)}`;
      const exitCode = num(detail.exitCode);
      if (exitCode !== null && exitCode !== 0) head += ` (exit code ${exitCode})`;
      body = clipMiddle(str(detail.output), options.maxOutputChars);
      break;
    }
    case "read":
      head = `Read ${str(detail.filePath)}`;
      break;
    case "edit":
      head = `Edited ${str(detail.filePath)}`;
      break;
    case "write":
      head = `Wrote ${str(detail.filePath)}`;
      break;
    case "search": {
      head = `Searched for ${clip(oneLine(str(detail.query)), 200)}`;
      const files = num(detail.numFiles);
      if (files !== null) head += ` (${files} files)`;
      break;
    }
    case "fetch":
      head = `Fetched ${str(detail.url)}`;
      break;
    case "sub_agent": {
      const kind = str(detail.subAgentType);
      head = `Started a sub-agent${kind ? ` (${kind})` : ""}: ${clip(oneLine(str(detail.description)), 300)}`;
      break;
    }
    case "plain_text": {
      const label = oneLine(str(detail.label));
      const text = str(detail.text).trim();
      head = `${name}: ${clip(label || oneLine(text), 300)}`;
      if (text && oneLine(text) !== label) {
        body = clip(text, options.maxThoughtChars);
        bodyLabel = "Details";
      }
      break;
    }
    case "plan":
      head = "Proposed a plan";
      body = clip(str(detail.text), options.maxThoughtChars);
      bodyLabel = "Plan";
      break;
    case "worktree_setup":
      head = `Set up worktree ${str(detail.branchName)}`;
      break;
    default: {
      const input = oneLine(stringify(detail.input));
      head = input ? `${name} ${clip(input, 300)}` : name;
      body = clipMiddle(stringify(detail.output), options.maxOutputChars);
    }
  }

  const status = str(item.status);
  if (status === "failed") {
    const error = oneLine(stringify(item.error));
    head += error ? ` (failed: ${clip(error, 300)})` : " (failed)";
  } else if (status === "running") {
    head += " (still running)";
  } else if (status === "canceled") {
    head += " (canceled)";
  }
  return { kind: "step", text: body ? `Tool: ${head}\n${bodyLabel}: ${body}` : `Tool: ${head}` };
}

function describeItem(raw: { type: string }, options: RenderOptions): Line | null {
  const item = raw as unknown as Rec;
  switch (raw.type) {
    case "user_message": {
      const text = clip(str(item.text), options.maxMessageChars);
      const images = Array.isArray(item.images) ? item.images.length : 0;
      if (!text && images === 0) return null;
      const attached = images > 0 ? `[${images} image${images === 1 ? "" : "s"} attached]` : "";
      return { kind: "message", text: `User: ${[text, attached].filter(Boolean).join(" ")}`, request: true };
    }
    case "assistant_message": {
      const text = str(item.text).trim();
      return text ? { kind: "message", text: `Assistant: ${clip(text, options.maxMessageChars)}` } : null;
    }
    case "reasoning": {
      const text = str(item.text).trim();
      return text ? { kind: "step", text: `Assistant (thinking): ${clip(text, options.maxThoughtChars)}` } : null;
    }
    case "tool_call":
      return describeToolCall(item, options);
    case "todo": {
      const tasks = Array.isArray(item.items) ? item.items.map(rec) : [];
      if (tasks.length === 0) return null;
      const lines = tasks.map((task) => {
        const status = str(task.status);
        const done = task.completed === true || status === "completed";
        return `- [${done ? "x" : " "}] ${oneLine(str(task.text))}${!done && status === "in_progress" ? " (in progress)" : ""}`;
      });
      return { kind: "step", text: `Task list:\n${lines.join("\n")}`, todo: true };
    }
    case "error": {
      const message = str(item.message).trim();
      return message ? { kind: "step", text: `Error: ${clip(message, 500)}` } : null;
    }
    case "notification": {
      const level = str(item.level);
      const message = str(item.message).trim();
      return message && level !== "info" ? { kind: "step", text: `Notice (${level}): ${clip(message, 500)}` } : null;
    }
    case "compaction":
      return str(item.status) === "completed"
        ? { kind: "step", text: "[The main session compacted its earlier context here]" }
        : null;
    case "provider_switch":
      return {
        kind: "step",
        text: `[Switched provider: ${str(item.fromProvider)} -> ${str(item.toProvider)}]`,
      };
    default:
      return null;
  }
}

/**
 * Renders, in timeline order, the newest stretch of history that fits the activity budget, and
 * before it the newest older requests and replies that fit the message budget, with a marker
 * wherever something was left out. Only the newest task list is kept, and it is always shown.
 */
export function renderHistory(entries: ReadonlyArray<TimelineEntryLike>, options: RenderOptions): RenderedHistory {
  let lines: Line[] = [];
  for (const entry of entries) {
    const line = describeItem(entry.item, options);
    if (line) lines.push(line);
  }
  let lastTodo = -1;
  lines.forEach((line, index) => {
    if (line.todo) lastTodo = index;
  });
  lines = lines.filter((line, index) => !line.todo || index === lastTodo);

  // each kept line also costs the blank line that separates it
  const cost = (line: Line): number => line.text.length + 2;
  const keep = new Set<number>();

  // 1. the newest stretch, everything in it, back as far as the activity budget reaches
  let windowStart = lines.length;
  let windowChars = 0;
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    if (windowChars + cost(lines[i]) > options.activityBudget) {
      if (windowStart === lines.length) {
        // the newest line alone is too long: keep its start rather than nothing
        lines[i].text = clip(lines[i].text, Math.max(200, options.activityBudget - 2));
        windowStart = i;
      }
      break;
    }
    windowStart = i;
    windowChars += cost(lines[i]);
  }
  for (let i = windowStart; i < lines.length; i += 1) keep.add(i);

  // 2. older messages: requests first, so a chatty agent's replies cannot push the user's
  // request out of view; up to maxMessages of each kind, counting those in the stretch
  const isMessage = (line: Line, request: boolean): boolean =>
    line.kind === "message" && Boolean(line.request) === request;
  const pickOlder = (request: boolean, budget: number): number => {
    let count = lines.slice(windowStart).filter((line) => isMessage(line, request)).length;
    let chars = 0;
    for (let i = windowStart - 1; i >= 0 && count < options.maxMessages; i -= 1) {
      if (!isMessage(lines[i], request)) continue;
      if (chars > 0 && chars + cost(lines[i]) > budget) break;
      keep.add(i);
      chars += cost(lines[i]);
      count += 1;
    }
    return chars;
  };
  const requestChars = pickOlder(true, Math.floor(options.messageBudget * 0.6));
  pickOlder(false, options.messageBudget - requestChars);

  // 3. the plan stays in view even when it was last updated long ago
  const todoIndex = lines.findIndex((line) => line.todo === true);
  if (todoIndex >= 0) keep.add(todoIndex);

  const out: string[] = [];
  let messages = 0;
  let steps = 0;
  let skipped = 0;
  for (let i = 0; i < lines.length; i += 1) {
    if (!keep.has(i)) {
      skipped += 1;
      continue;
    }
    if (out.length === 0 && (options.hasOlder || skipped > 0)) {
      out.push("[Earlier history omitted]");
    } else if (skipped > 0) {
      out.push(`[… ${skipped} earlier item${skipped === 1 ? "" : "s"} omitted …]`);
    }
    skipped = 0;
    out.push(lines[i].text);
    if (lines[i].kind === "message") messages += 1;
    else steps += 1;
  }
  return { text: out.join("\n\n"), messages, steps };
}
