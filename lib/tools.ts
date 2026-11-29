import { z } from "zod";
import { parseIsoDate, resolveDeadline } from "./dates";
import { listSpeakers, normalise, quoteIsInTranscript } from "./transcript";
import type { ActionItem, ToolSchema } from "./types";

export const TOOL_SCHEMAS: ToolSchema[] = [
  {
    type: "function",
    function: {
      name: "resolve_date",
      description:
        "Convert a deadline phrase from the meeting (e.g. 'by Friday', 'tomorrow', 'next Tuesday', 'end of the month', 'December 7') into a calendar date, relative to the meeting date. Always use this instead of working dates out yourself.",
      parameters: {
        type: "object",
        properties: { phrase: { type: "string", description: "The deadline words exactly as spoken." } },
        required: ["phrase"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "add_action_item",
      description:
        "Record one action item. Call once per commitment. The owner must be a speaker in the transcript (or 'Unassigned'), and quote must be copied word for word from the transcript.",
      parameters: {
        type: "object",
        properties: {
          task: { type: "string", description: "Short imperative task, e.g. 'Fix the webhook retry bug'." },
          owner: { type: "string", description: "Speaker name responsible, or 'Unassigned'." },
          due_date: { type: "string", description: "YYYY-MM-DD from resolve_date, or omit if no deadline was given." },
          due_label: { type: "string", description: "The deadline words as spoken, e.g. 'by Wednesday'." },
          priority: { type: "string", enum: ["high", "medium", "low"] },
          quote: { type: "string", description: "The exact sentence from the transcript this item comes from." },
        },
        required: ["task", "owner", "priority", "quote"],
      },
    },
  },
];

const AddItemArgs = z.object({
  task: z.string().trim().min(3, "task is too short").max(200, "task is too long"),
  owner: z.string().trim().min(1),
  due_date: z.string().trim().optional().nullable(),
  due_label: z.string().trim().max(60).optional().nullable(),
  priority: z.enum(["high", "medium", "low"]),
  quote: z.string().trim().min(1).max(500),
});

const ResolveArgs = z.object({ phrase: z.string().trim().min(1).max(60) });

export interface ToolOutcome {
  ok: boolean;
  result: Record<string, unknown>;
  item?: ActionItem;
}

function words(text: string): Set<string> {
  return new Set(normalise(text).split(/[^a-z0-9]+/).filter((w) => w.length > 2));
}

/** Word-overlap similarity between two task descriptions (0..1). */
export function similarity(a: string, b: string): number {
  const wa = words(a);
  const wb = words(b);
  if (wa.size === 0 || wb.size === 0) return 0;
  let shared = 0;
  for (const w of wa) if (wb.has(w)) shared++;
  return shared / (wa.size + wb.size - shared);
}

/**
 * Holds the state for one extraction run and validates every tool call.
 * This is the guardrail layer: the model can only add items that pass these checks.
 */
export class ToolSession {
  readonly speakers: string[];
  readonly items: ActionItem[] = [];

  constructor(
    readonly transcript: string,
    readonly meetingDate: string,
  ) {
    this.speakers = listSpeakers(transcript);
  }

  run(name: string, rawArgs: string): ToolOutcome {
    let args: unknown;
    try {
      args = JSON.parse(rawArgs || "{}");
    } catch {
      return { ok: false, result: { error: "Arguments were not valid JSON." } };
    }
    if (name === "resolve_date") return this.resolveDate(args);
    if (name === "add_action_item") return this.addItem(args);
    return { ok: false, result: { error: `Unknown tool '${name}'.` } };
  }

  private resolveDate(args: unknown): ToolOutcome {
    const parsed = ResolveArgs.safeParse(args);
    if (!parsed.success) return { ok: false, result: { error: "phrase is required." } };
    const resolved = resolveDeadline(parsed.data.phrase, this.meetingDate);
    if (!resolved) {
      return {
        ok: false,
        result: { error: `Couldn't understand '${parsed.data.phrase}'. Leave due_date empty and keep due_label.` },
      };
    }
    return { ok: true, result: { phrase: parsed.data.phrase, ...resolved } };
  }

  private addItem(args: unknown): ToolOutcome {
    const parsed = AddItemArgs.safeParse(args);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      return { ok: false, result: { error: `${issue?.path.join(".") || "args"}: ${issue?.message}` } };
    }
    const a = parsed.data;

    const owner =
      a.owner.toLowerCase() === "unassigned"
        ? "Unassigned"
        : this.speakers.find((s) => s.toLowerCase() === a.owner.toLowerCase() || s.split(" ")[0]!.toLowerCase() === a.owner.toLowerCase());
    if (!owner) {
      return {
        ok: false,
        result: { error: `'${a.owner}' is not a speaker. Use one of: ${this.speakers.join(", ")}, or 'Unassigned'.` },
      };
    }

    if (!quoteIsInTranscript(a.quote, this.transcript)) {
      return { ok: false, result: { error: "quote must be copied word for word from the transcript." } };
    }

    let dueDate: string | null = null;
    if (a.due_date) {
      const d = parseIsoDate(a.due_date);
      if (!d) return { ok: false, result: { error: "due_date must be YYYY-MM-DD (use resolve_date)." } };
      if (a.due_date < this.meetingDate) {
        return { ok: false, result: { error: "due_date is before the meeting date." } };
      }
      dueDate = a.due_date;
    }

    const duplicate = this.items.find((i) => i.owner === owner && similarity(i.task, a.task) >= 0.6);
    if (duplicate) {
      return { ok: false, result: { error: `Duplicate of ${duplicate.id} ('${duplicate.task}').` } };
    }

    const item: ActionItem = {
      id: `A${this.items.length + 1}`,
      task: a.task.charAt(0).toUpperCase() + a.task.slice(1),
      owner,
      dueDate,
      dueLabel: a.due_label || null,
      priority: a.priority,
      quote: a.quote,
    };
    this.items.push(item);
    return { ok: true, result: { id: item.id, saved: true }, item };
  }
}
