/** Value types for configuration. */

/** Whether to print the client name above its tasks. */
export type ClientHeadingMode = "always" | "auto" | "never";

/** Everything the views need in order to render, plus why they cannot. */
export interface PlannerConfig {
  /**
   * Absolute path to the Atlas page, the HTML the Claude artifact runs, or
   * null when neither the setting nor the vault gives one.
   */
  atlasPagePath: null | string;
  /** The older sidebar page, read when `atlasPagePath` is missing; null when the page is set. */
  atlasFallbackPath: null | string;
  /** The Atlas server's address; empty to show the page file instead. */
  atlasUrl: string;
  /** Key of the local dashboard server under `mcpServers` in the Claude desktop config. */
  atlasServer: string;
  /** Client headings to show. Empty means show every client. */
  clients: string[];
  /** Absolute path to `Dashboard.md`, or null when it could not be resolved. */
  dashboardPath: string | null;
  /** Seconds between fallback re-reads; 0 disables polling. */
  pollSeconds: number;
  /** Reason shown in the view when `dashboardPath` is null. */
  problem: string | null;
  showClientHeadings: ClientHeadingMode;
  /** Whether `- [x]` tasks appear. */
  showCompleted: boolean;
  /**
   * Absolute path to the vault, or null when it is not known.
   *
   * Task links are written relative to the vault, not to the dashboard, so
   * this is what a `[Details](Clients/…)` target resolves against. Without it
   * those links render as plain text.
   */
  vaultRoot: null | string;
}

/** The extension's own settings, as read from VS Code. */
export interface PlannerSettings {
  atlasPage: string;
  atlasServer: string;
  atlasUrl: string;
  clients: string[];
  dashboardPath: string;
  pollSeconds: number;
  showClientHeadings: ClientHeadingMode;
  showCompleted: boolean;
  vaultRoot: string;
}

/**
 * The parts of `~/.claude/obsidian.json` this extension uses.
 *
 * The same file backs the planner and obsidian Claude Code plugins, so a
 * repository already mapped there needs no extension settings at all.
 */
export interface SharedObsidianConfig {
  /** Absolute path prefix to client name. */
  clients?: Record<string, string>;
  /** Dashboard path, relative to `vault`. */
  dashboard?: string;
  /** Absolute path to the Obsidian vault. */
  vault?: string;
}
