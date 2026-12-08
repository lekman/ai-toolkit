export type Line = Readonly<{ amount: number }>;
export type Invoice = Readonly<{ id: string; due: Date; lines: Line[] }>;
export const CURRENCIES = ["EUR", "SEK"] as const;
