import { parseLines } from "./transcript";
import type { CompletionRequest, CompletionResponse, LLMClient, Priority, ToolCall } from "./types";

/**
 * Two fake LLM clients, used by the tests and by demo mode (no API key needed).
 *
 * - ScriptedClient replays a fixed list of replies (for precise unit tests).
 * - DemoClient reads the transcript and acts like a model would: it finds commitments
 *   with simple rules, calls resolve_date for each deadline, then add_action_item for
 *   each item, then writes a summary. It goes through the same agent loop and the same
 *   tool validation as a real model.
 */

export class ScriptedClient implements LLMClient {
  readonly requests: CompletionRequest[] = [];
  private index = 0;

  constructor(private readonly replies: CompletionResponse[]) {}

  async complete(request: CompletionRequest): Promise<CompletionResponse> {
    this.requests.push(structuredClone(request));
    const reply = this.replies[this.index++];
    if (!reply) throw new Error("ScriptedClient ran out of replies");
    return reply;
  }
}

export function toolCall(id: string, name: string, args: Record<string, unknown>): ToolCall {
  return { id, type: "function", function: { name, arguments: JSON.stringify(args) } };
}

export interface Commitment {
  owner: string;
  task: string;
  deadline: string | null; // phrase with preposition, e.g. "by Friday"
  quote: string;
  priority: Priority;
}

const WD = "monday|tuesday|wednesday|thursday|friday|saturday|sunday";
const MON = "january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec";
const DEADLINES: RegExp[] = [
  /\b(?:by |before |until )?(?:the )?(end of (?:the )?(?:day|week|month)|eod|eow|eom)\b/i,
  new RegExp(`\\b(?:by|before|on) ((?:next |this )?(?:${WD}))\\b`, "i"),
  new RegExp(`\\b(next (?:${WD}))\\b`, "i"),
  new RegExp(`\\b(?:by|before|on) ((?:${MON})\\.? \\d{1,2}(?:st|nd|rd|th)?)\\b`, "i"),
  /\b(?:by )?(tomorrow|today|tonight)\b/i,
  /\b(next week|in \d{1,3} (?:days?|weeks?))\b/i,
];

const URGENT = /\b(blocked|blocker|urgent|asap|critical|bug|fails?|broken)\b/i;

function findDeadline(text: string): { phrase: string; match: string } | null {
  for (const re of DEADLINES) {
    const m = re.exec(text);
    if (m) {
      const match = m[0];
      const prep = /^(by|before|on|until)\b/i.exec(match)?.[1];
      return { phrase: prep ? `${prep.toLowerCase()} ${m[1]}` : m[1]!, match };
    }
  }
  return null;
}

function cleanTask(raw: string, deadlineMatch: string | null): string {
  let t = raw;
  if (deadlineMatch) t = t.replace(deadlineMatch, "");
  t = t
    .replace(/^(also|just|quickly|then|go ahead and)\s+/i, "")
    .replace(/\s+(too|as well|at some point|soon)\s*([.?!]*)$/i, "$2")
    .replace(/\s+/g, " ")
    .replace(/[\s,.?!]+$/, "")
    .trim();
  return t.charAt(0).toUpperCase() + t.slice(1);
}

const VAGUE = /^(do (that|it|this)|handle (that|it)|sort (that|it) out|look into it|try)$/i;

/** Rule-based commitment finder used by demo mode. */
export function findCommitments(transcript: string): Commitment[] {
  const lines = parseLines(transcript);
  const speakers = [...new Set(lines.map((l) => l.speaker))];
  const isSpeaker = (name: string) => speakers.find((s) => s.split(" ")[0]!.toLowerCase() === name.toLowerCase());
  const out: Commitment[] = [];

  for (const line of lines) {
    const sentences = line.text.split(/(?<=[.?!])\s+/);
    for (const sentence of sentences) {
      let owner: string | undefined;
      let rest: string | undefined;

      const self = /\b(?:I'll|I will|I can|I'm going to|I am going to|let me)\s+(.+)$/i.exec(sentence);
      const ask = /\b([A-Z][a-z]+),?\s+(?:can|could|would) you\s+(.+)$/.exec(sentence);
      const third = /\b([A-Z][a-z]+) (?:will|is going to)\s+(.+)$/.exec(sentence);
      const nobody = /\b(?:someone|somebody) (?:should|needs to|must)\s+(.+)$/i.exec(sentence);

      if (ask && isSpeaker(ask[1]!)) {
        owner = isSpeaker(ask[1]!);
        rest = ask[2];
      } else if (self) {
        owner = line.speaker;
        rest = self[1];
      } else if (third && isSpeaker(third[1]!)) {
        owner = isSpeaker(third[1]!);
        rest = third[2];
      } else if (nobody) {
        owner = "Unassigned";
        rest = nobody[1];
      }
      if (!owner || !rest) continue;

      const deadline = findDeadline(rest);
      const task = cleanTask(rest, deadline?.match ?? null);
      if (task.length < 3 || VAGUE.test(task)) continue;

      let priority: Priority = deadline ? "medium" : "low";
      if (URGENT.test(sentence) || URGENT.test(line.text)) priority = "high";

      out.push({ owner, task, deadline: deadline?.phrase ?? null, quote: sentence, priority });
    }
  }
  return out;
}

const DAY_MS = 86_400_000;

export class DemoClient implements LLMClient {
  private counter = 0;

  async complete(request: CompletionRequest): Promise<CompletionResponse> {
    const system = request.messages.find((m) => m.role === "system")?.content ?? "";
    const user = request.messages.find((m) => m.role === "user")?.content ?? "";
    const meetingDate = /took place on (\d{4}-\d{2}-\d{2})/.exec(system)?.[1] ?? "";
    const transcript = /"""\n([\s\S]*)\n"""/.exec(user)?.[1] ?? user;

    // What has happened so far in the loop?
    const calls = request.messages.flatMap((m) => m.tool_calls ?? []);
    const results = new Map<string, Record<string, unknown>>();
    for (const m of request.messages) {
      if (m.role === "tool" && m.tool_call_id) results.set(m.tool_call_id, JSON.parse(m.content ?? "{}"));
    }
    const resolved = new Map<string, string>(); // phrase -> date
    for (const c of calls.filter((c) => c.function.name === "resolve_date")) {
      const phrase = (JSON.parse(c.function.arguments) as { phrase: string }).phrase;
      const date = results.get(c.id)?.date;
      if (typeof date === "string") resolved.set(phrase, date);
    }
    const added = calls.filter((c) => c.function.name === "add_action_item");

    const commitments = findCommitments(transcript);

    // Step 1: resolve every deadline phrase.
    const phrases = [...new Set(commitments.map((c) => c.deadline).filter((p): p is string => !!p))];
    if (!calls.some((c) => c.function.name === "resolve_date") && phrases.length > 0) {
      return { content: null, tool_calls: phrases.map((p) => this.call("resolve_date", { phrase: p })) };
    }

    // Step 2: record each item.
    if (added.length === 0 && commitments.length > 0) {
      const soon = (date: string | undefined) =>
        !!date && !!meetingDate && Date.parse(date) - Date.parse(meetingDate) <= 2 * DAY_MS;
      return {
        content: null,
        tool_calls: commitments.map((c) => {
          const date = c.deadline ? resolved.get(c.deadline) : undefined;
          const priority: Priority = c.priority === "high" || soon(date) ? "high" : c.priority;
          return this.call("add_action_item", {
            task: c.task,
            owner: c.owner,
            ...(date ? { due_date: date } : {}),
            ...(c.deadline ? { due_label: c.deadline } : {}),
            priority,
            quote: c.quote,
          });
        }),
      };
    }

    // Step 3: summarise what was saved.
    const saved = added
      .filter((c) => results.get(c.id)?.saved === true)
      .map((c) => JSON.parse(c.function.arguments) as { owner: string; task: string; due_date?: string });
    if (saved.length === 0) {
      return { content: "I couldn't find any clear commitments in this transcript.", tool_calls: [] };
    }
    const owners = new Set(saved.map((s) => s.owner).filter((o) => o !== "Unassigned"));
    const dated = saved.filter((s) => s.due_date).sort((a, b) => a.due_date!.localeCompare(b.due_date!));
    const undated = saved.length - dated.length;
    const parts = [
      `Found ${saved.length} action item${saved.length === 1 ? "" : "s"} for ${owners.size} ${owners.size === 1 ? "person" : "people"}.`,
    ];
    if (dated[0]) parts.push(`First due: "${dated[0].task}" (${dated[0].owner}, ${dated[0].due_date}).`);
    if (undated > 0) parts.push(`${undated} item${undated === 1 ? " has" : "s have"} no deadline yet.`);
    return { content: parts.join(" "), tool_calls: [] };
  }

  private call(name: string, args: Record<string, unknown>): ToolCall {
    this.counter++;
    return toolCall(`call_${this.counter}`, name, args);
  }
}
