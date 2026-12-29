import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const read = (path: string) =>
  readFileSync(join(import.meta.dir, "..", path), "utf8");

const marketplace: { plugins: { name: string; description: string }[] } =
  JSON.parse(read(".claude-plugin/marketplace.json"));

test("Mail describes the read sweep outside Junk", () => {
  const mail = marketplace.plugins.find((p) => p.name === "mail");
  for (const text of [mail?.description, read("plugins/mail/README.md")]) {
    expect(text).toContain("Archive");
    expect(text).toContain("Deleted Items");
    expect(text).toContain("as read");
  }
});

test("the Git guide lists all guards and one policy for unreadable files", () => {
  const doc = read("plugins/git/README.md").replace(/\s+/g, " ");
  const hooks = JSON.parse(read("plugins/git/hooks/hooks.json")).hooks;
  expect(hooks.PreToolUse).toHaveLength(3);
  expect(doc).toContain("three guards");
  expect(doc).toContain("What the guard cannot read does not block");
  expect(doc).not.toContain("cannot be read, the guard counts it as dependent");
});

test("the Planner guide agrees with the daily source of truth", () => {
  const guide = read("plugins/planner/README.md").replace(/\s+/g, " ");
  expect(read("plugins/planner/skills/today/SKILL.md")).toContain(
    "Reach the Task Database",
  );
  expect(guide).toContain("/planner:today` reads the task database first");
  expect(guide).not.toContain("source order: dashboard first");
});

test("the index lists each marketplace plugin and its install command", () => {
  const index = read("plugins/README.md");
  for (const { name } of marketplace.plugins) {
    expect(index).toContain(`/plugin install ${name}@ai-toolkit`);
    expect(index).toContain(`**${name}**`);
  }
  for (const skill of ["git/skills/ci", "share/skills/page"])
    expect(index).toContain(`(${skill}/SKILL.md)`);
});
