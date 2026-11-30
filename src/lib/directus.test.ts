import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { directusClientFor } from "@/lib/directus-client";

describe("directusClientFor", () => {
  it("attaches a static token when one is provided", async () => {
    const client = directusClientFor("site-token");
    assert.equal("getToken" in client, true);
    if (!("getToken" in client) || typeof client.getToken !== "function") {
      return;
    }

    assert.equal(await client.getToken(), "site-token");
  });

  it("omits the token when the secret is missing or blank", () => {
    assert.equal("getToken" in directusClientFor(undefined), false);
    assert.equal("getToken" in directusClientFor("  "), false);
  });
});
