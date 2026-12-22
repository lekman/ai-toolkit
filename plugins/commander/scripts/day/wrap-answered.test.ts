import { describe, expect, it } from "bun:test";

import { answeredCount } from "./wrap.ts";

describe("questions answered on a day", () => {
  it("counts each ask of a client once, however often it was closed", () => {
    expect(
      answeredCount([
        {
          clientId: "acme",
          ask: "Approve web-catalog#146, or tell me to admin merge it. (identity: main needs one approval)",
        },
        {
          clientId: "acme",
          ask: "Acme: approve or admin merge https://github.com/acme/web-catalog/pull/146 (identity: you wrote it)",
        },
        { clientId: "acme", ask: "Renew the certificate." },
        { clientId: "globex", ask: "Renew the certificate." },
      ]),
    ).toBe(3);
  });

  it("is zero when nothing was answered", () => {
    expect(answeredCount([])).toBe(0);
  });
});
