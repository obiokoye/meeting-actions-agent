import type { ActionItem } from "./types";

/** Action items as a Markdown checklist, grouped by owner, ready to paste into Slack, Notion or an email. */
export function toMarkdown(items: ActionItem[], title = "Action items"): string {
  const byOwner = new Map<string, ActionItem[]>();
  for (const item of items) byOwner.set(item.owner, [...(byOwner.get(item.owner) ?? []), item]);
  const lines = [`## ${title}`, ""];
  for (const [owner, list] of byOwner) {
    lines.push(`**${owner}**`);
    for (const i of list) {
      const due = i.dueDate ? ` (due ${i.dueDate})` : "";
      const flag = i.priority === "high" ? " [high]" : "";
      lines.push(`- [ ] ${i.task}${due}${flag}`);
    }
    lines.push("");
  }
  return lines.join("\n").trimEnd() + "\n";
}

export function sortItems(items: ActionItem[]): ActionItem[] {
  const rank = { high: 0, medium: 1, low: 2 } as const;
  return [...items].sort(
    (a, b) =>
      (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999") || rank[a.priority] - rank[b.priority],
  );
}
