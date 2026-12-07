/**
 * What the Storybook's sources may do. The site is public, so nothing but the
 * made-up fixtures may reach a page. Each function returns the reasons a
 * source breaks its rule, and an empty list when it keeps it.
 */

/** Reaching outside the repository: the home folder, the environment, a command or the network. */
const OUTSIDE: [RegExp, string][] = [
  [
    /homedir|\.claude\b|COMMANDER_HOME/,
    "names the home folder or the commander's folder",
  ],
  [/process\.env\.(?!CHROME_PATH\b)/, "reads the environment"],
  [/child_process|Bun\.spawn|Bun\.\$|\bexecSync\b/, "runs a command"],
  [/\bfetch\(|node:https?|WebSocket/, "uses the network"],
];

/** Reading a file, by any of the usual ways. */
const READS =
  /\bread\w*Sync\b|\breadFile\b|\breaddir\b|createReadStream|Bun\.file|node:fs\/promises|\brequire\(|\bimport\(/;

const DAY = "../../../plugins/commander/scripts/day";

/** Every import of a source: where from, and whether it brings in types only. */
function imports(
  text: string,
): { from: string; names: string; typeOnly: boolean }[] {
  return [
    ...text.matchAll(/import\s+(type\s+)?([^;]*?)\s+from\s+"([^"]+)"/g),
  ].map((m) => ({ from: m[3]!, names: m[2]!, typeOnly: Boolean(m[1]) }));
}

const outside = (text: string) =>
  OUTSIDE.filter(([pattern]) => pattern.test(text)).map(([, why]) => why);

/**
 * A story or a fixture: data and markup only.
 * @param text The source.
 * @param allowed The modules it may import.
 * @returns The reasons it breaks the rule.
 */
export function dataOnly(text: string, allowed: RegExp): string[] {
  return [
    ...outside(text),
    ...(READS.test(text) || /node:fs/.test(text)
      ? ["reads or writes a file"]
      : []),
    ...imports(text)
      .filter((i) => !allowed.test(i.from))
      .map((i) => `imports ${i.from}`),
  ];
}

/**
 * A script that decides what the pages hold. It may write files and may not
 * read one. From the plugin it may take the fixtures and the render
 * functions, and from io.ts types only, because io.ts can read a real day.
 * @param text The source.
 * @returns The reasons it breaks the rule.
 */
export function pageProducer(text: string): string[] {
  const reasons = [...outside(text)];
  if (READS.test(text)) reasons.push("reads a file");
  for (const i of imports(text)) {
    if (i.from === "node:path" || i.from === "./variants.ts") continue;
    if (i.from === "node:fs") {
      const names = i.names
        .replace(/[{}\s]/g, "")
        .split(",")
        .filter(Boolean);
      const extra = names.filter(
        (n) => !["mkdirSync", "writeFileSync"].includes(n),
      );
      if (extra.length || !i.names.includes("{"))
        reasons.push(
          `takes more from node:fs than writing: ${extra.join(", ") || i.names}`,
        );
      continue;
    }
    if (i.from === `${DAY}/io.ts`) {
      if (!i.typeOnly)
        reasons.push("imports io.ts at run time, which can read a real day");
      continue;
    }
    if (i.from === `${DAY}/render.ts` || i.from.startsWith(`${DAY}/fixtures/`))
      continue;
    reasons.push(`imports ${i.from}`);
  }
  return reasons;
}

/**
 * The picture script. It reads the built site and drives Chrome, and it may
 * not take anything from the plugin or decide what a page holds.
 * @param text The source.
 * @returns The reasons it breaks the rule.
 */
export function pictureTaker(text: string): string[] {
  return [
    ...outside(text),
    ...imports(text)
      .filter(
        (i) => !["node:fs", "node:path", "puppeteer-core"].includes(i.from),
      )
      .map((i) => `imports ${i.from}`),
  ];
}

/**
 * The script that compares pictures. It reads and writes pictures, and it
 * may not take anything from the plugin or decide what a page holds.
 * @param text The source.
 * @returns The reasons it breaks the rule.
 */
export function pictureComparer(text: string): string[] {
  return [
    ...outside(text),
    ...imports(text)
      .filter(
        (i) =>
          !["node:fs", "node:path", "pngjs", "./compare.ts"].includes(i.from),
      )
      .map((i) => `imports ${i.from}`),
  ];
}
