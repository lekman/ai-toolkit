export class Loader {
  static invoices(): Promise<Response> {
    return fetch("/invoices"); // expect: plugin/no-requests
  }
}
