import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";

import { searchYoutubeTracks } from "@/lib/playlist-sync/youtube-api";

const originalFetch = globalThis.fetch;

describe("YouTube search text", () => {
  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it("decodes each XML entity once", async () => {
    globalThis.fetch = (input) => {
      const url = String(input);
      if (url.includes("/search")) {
        return Promise.resolve(
          Response.json({ items: [{ id: { videoId: "abc" } }] })
        );
      }

      return Promise.resolve(
        Response.json({
          items: [
            {
              contentDetails: { duration: "PT3M" },
              id: "abc",
              snippet: {
                channelTitle: "Band - Topic",
                title: "A &amp;lt; B &amp;amp; C",
              },
            },
          ],
        })
      );
    };

    const candidates = await searchYoutubeTracks("token", "A", "Band");
    assert.equal(candidates[0]?.title, "A &lt; B &amp; C");
  });
});
