import { describe, expect, it } from "vitest";
import { resolveDeadline } from "@/lib/dates";

// 2026-11-30 is a Monday.
const MEETING = "2026-11-30";
const at = (phrase: string) => resolveDeadline(phrase, MEETING)?.date ?? null;

describe("resolveDeadline", () => {
  it.each([
    ["today", "2026-11-30"],
    ["by end of day", "2026-11-30"],
    ["tomorrow", "2026-12-01"],
    ["by Wednesday", "2026-12-02"],
    ["Friday", "2026-12-04"],
    ["by end of the week", "2026-12-04"],
    ["next week", "2026-12-07"],
    ["by next Tuesday", "2026-12-08"],
    ["in 2 weeks", "2026-12-14"],
    ["in 3 days", "2026-12-03"],
    ["end of the month", "2026-11-30"],
    ["on December 7", "2026-12-07"],
    ["7th December", "2026-12-07"],
    ["2026-12-24", "2026-12-24"],
  ])("%s -> %s", (phrase, expected) => {
    expect(at(phrase)).toBe(expected);
  });

  it("treats a weekday equal to the meeting day as next week", () => {
    expect(at("by Monday")).toBe("2026-12-07");
  });

  it("rolls a month-day that already passed into next year", () => {
    expect(at("March 3")).toBe("2027-03-03");
  });

  it("returns the weekday name", () => {
    expect(resolveDeadline("by Friday", MEETING)?.weekday).toBe("Friday");
  });

  it("returns null for phrases it doesn't understand", () => {
    expect(at("whenever")).toBeNull();
    expect(at("soonish")).toBeNull();
    expect(resolveDeadline("Friday", "not-a-date")).toBeNull();
  });
});
