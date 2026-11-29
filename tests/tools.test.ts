import { describe, expect, it } from "vitest";
import { ToolSession, similarity } from "@/lib/tools";
import { listSpeakers, quoteIsInTranscript } from "@/lib/transcript";

const TRANSCRIPT = `[00:01] Amaka Obi: I'll send the board pack by Friday.
[00:09] Tunde: Amaka, can you also book the venue?
Sarah (00:20): Sure thing.`;

const session = () => new ToolSession(TRANSCRIPT, "2026-11-30");
const add = (s: ToolSession, args: Record<string, unknown>) => s.run("add_action_item", JSON.stringify(args));

describe("transcript parsing", () => {
  it("finds speakers in several timestamp formats", () => {
    expect(listSpeakers(TRANSCRIPT)).toEqual(["Amaka Obi", "Tunde", "Sarah"]);
  });

  it("matches quotes ignoring case and spacing", () => {
    expect(quoteIsInTranscript("i'll send the  board pack by friday.", TRANSCRIPT)).toBe(true);
    expect(quoteIsInTranscript("I'll send the budget by Friday.", TRANSCRIPT)).toBe(false);
  });
});

describe("ToolSession", () => {
  const valid = {
    task: "Send the board pack",
    owner: "Amaka Obi",
    due_date: "2026-12-04",
    due_label: "by Friday",
    priority: "medium",
    quote: "I'll send the board pack by Friday.",
  };

  it("saves a valid item", () => {
    const s = session();
    const out = add(s, valid);
    expect(out.ok).toBe(true);
    expect(out.item).toMatchObject({ id: "A1", owner: "Amaka Obi", dueDate: "2026-12-04" });
    expect(s.items).toHaveLength(1);
  });

  it("accepts a first name for a multi-word speaker", () => {
    expect(add(session(), { ...valid, owner: "amaka" }).item?.owner).toBe("Amaka Obi");
  });

  it("rejects an owner who isn't in the meeting", () => {
    const out = add(session(), { ...valid, owner: "Bola" });
    expect(out.ok).toBe(false);
    expect(String(out.result.error)).toContain("not a speaker");
  });

  it("allows Unassigned", () => {
    expect(add(session(), { ...valid, owner: "unassigned" }).item?.owner).toBe("Unassigned");
  });

  it("rejects a quote that isn't in the transcript (hallucination guard)", () => {
    const out = add(session(), { ...valid, quote: "Amaka promised to double the budget." });
    expect(out.ok).toBe(false);
    expect(String(out.result.error)).toContain("word for word");
  });

  it("rejects bad or past due dates", () => {
    expect(add(session(), { ...valid, due_date: "Friday" }).ok).toBe(false);
    expect(add(session(), { ...valid, due_date: "2026-11-01" }).ok).toBe(false);
  });

  it("rejects duplicates for the same owner", () => {
    const s = session();
    add(s, valid);
    const out = add(s, { ...valid, task: "Send board pack" });
    expect(out.ok).toBe(false);
    expect(String(out.result.error)).toContain("Duplicate");
  });

  it("validates the schema with zod", () => {
    expect(add(session(), { ...valid, priority: "urgent" }).ok).toBe(false);
    expect(add(session(), { ...valid, task: "x" }).ok).toBe(false);
  });

  it("handles bad JSON and unknown tools", () => {
    expect(session().run("add_action_item", "{not json").ok).toBe(false);
    expect(session().run("delete_everything", "{}").result.error).toContain("Unknown tool");
  });

  it("resolve_date returns a date or a helpful error", () => {
    expect(session().run("resolve_date", JSON.stringify({ phrase: "by Friday" })).result).toMatchObject({
      date: "2026-12-04",
      weekday: "Friday",
    });
    expect(session().run("resolve_date", JSON.stringify({ phrase: "someday" })).ok).toBe(false);
  });

  it("scores task similarity", () => {
    expect(similarity("Send the board pack", "send board pack")).toBeGreaterThan(0.6);
    expect(similarity("Send the board pack", "Book the venue")).toBeLessThan(0.2);
  });
});
