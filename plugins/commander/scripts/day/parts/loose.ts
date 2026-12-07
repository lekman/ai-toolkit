/** The Admin session's finance pack has no fixed shape, so its rows are read with care. */

export interface AdminRow {
  [key: string]: unknown;
}

/**
 * A value as a list of rows.
 * @param value What the pack holds at a key.
 * @returns The rows, or an empty list when the value is not a list.
 */
export const rows = (value: unknown): AdminRow[] =>
  Array.isArray(value) ? (value as AdminRow[]) : [];
