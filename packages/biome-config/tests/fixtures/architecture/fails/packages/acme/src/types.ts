// A function in types.ts is also a loose exported function, so it breaks
// both rules.
export type Invoice = Readonly<{ id: string; total: number }>;
export type Check = (invoice: Invoice) => boolean;
export class InvoiceStore { items: Invoice[] = []; } // expect: plugin/types-hold-types
export function emptyInvoice(): Invoice { return { id: "", total: 0 }; } // expect: plugin/types-hold-types, plugin/logic-static-classes
export const isPaid = (invoice: Invoice) => invoice.total === 0; // expect: plugin/types-hold-types, plugin/logic-static-classes
export const RULES = { paid: () => true }; // expect: plugin/types-hold-types
export const Empty = class { value = 0; }; // expect: plugin/types-hold-types
