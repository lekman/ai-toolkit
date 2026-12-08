// An app is outside packages/, so the package rules do not apply.
export async function start(): Promise<Response> {
  const started = Date.now();
  const response = await fetch(`/invoices?since=${started}`);
  return response;
}
