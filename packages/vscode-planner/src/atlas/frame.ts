/** The console as the Atlas server serves it, shown in a frame. */

/** How long the console may take before the view says the server does not answer. */
const PATIENCE_MILLISECONDS = 15_000;

/** Builds the webview page that frames the server's console. */
export class Frame {
  /**
   * The console's address on the server.
   *
   * @param server - The `planner.atlasUrl` setting.
   * @param client - The open repository's client key, or null.
   * @returns The address, or null when the setting is empty or not a safe
   *   web address. Plain `http` is for this machine only.
   */
  static url(server: string, client: null | string): null | string {
    let url: URL;
    try {
      url = new URL(server.trim());
    } catch {
      return null;
    }
    const local = url.hostname === "127.0.0.1" || url.hostname === "localhost";
    if (url.protocol !== "https:" && !(url.protocol === "http:" && local)) {
      return null;
    }
    const address = new URL("/console", url.origin);
    if (client) address.hash = `client=${client}`;
    return address.href;
  }

  /**
   * Build the webview's HTML.
   *
   * The frame may reach its own server and nothing else. VS Code lets no
   * framed page open a window, so the console posts each link to this page,
   * which passes it on to the extension. Messages count only when they come
   * from the server's own origin.
   *
   * @param url - The address from `Frame.url`.
   * @param nonce - A fresh nonce for this page's script.
   * @returns The HTML to set on the webview.
   */
  static page(url: string, nonce: string): string {
    const { origin } = new URL(url);
    const csp = [
      "default-src 'none'",
      `frame-src ${origin}`,
      "style-src 'unsafe-inline'",
      `script-src 'nonce-${nonce}'`,
    ].join("; ");
    return `<!doctype html>
<html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<style>
  html, body { height: 100%; margin: 0; padding: 0; overflow: hidden; }
  iframe { display: block; width: 100%; height: 100%; border: 0; }
  p { margin: 0; padding: 8px 12px; font-family: var(--vscode-font-family); }
</style></head><body>
<p id="note" role="status" hidden>The Atlas server at ${origin} does not answer. Check that Tailscale is on, then choose Refresh.</p>
<iframe src="${url.replaceAll('"', "&quot;")}" title="Atlas" allow="clipboard-write; local-network-access"></iframe>
<script nonce="${nonce}">
  const vscode = acquireVsCodeApi();
  const note = document.getElementById("note");
  const timer = setTimeout(() => { note.hidden = false; }, ${PATIENCE_MILLISECONDS});
  addEventListener("message", ({ data, origin }) => {
    if (origin !== ${JSON.stringify(origin)} || !data) return;
    if (data.type === "atlas:ready") { clearTimeout(timer); note.hidden = true; }
    if (data.type === "atlas:open") vscode.postMessage({ type: "atlas", id: 1, kind: "openLink", url: data.url });
  });
</script></body></html>`;
  }
}
