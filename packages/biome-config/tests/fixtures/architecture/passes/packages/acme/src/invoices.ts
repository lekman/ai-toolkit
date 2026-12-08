import type { Invoice } from "./types";

/** The rules for an invoice, as static methods named for what they do. */
export class Invoices {
  static total(invoice: Invoice): number {
    return invoice.lines.reduce((sum, line) => sum + line.amount, 0);
  }

  static overdue(invoice: Invoice, now: Date): boolean {
    return invoice.due.getTime() < now.getTime();
  }

  static async load(
    id: string,
    load: (id: string) => Promise<Invoice>,
  ): Promise<Invoice> {
    return await load(id);
  }
}
