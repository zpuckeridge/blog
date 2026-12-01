import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";

import {
  applyYoutubeOperations,
  searchYoutubeTracks,
} from "@/lib/playlist-sync/youtube-api";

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

  it("inserts the rest of a playlist when one video is missing", async () => {
    const inserted: { position: number; videoId: string }[] = [];
    globalThis.fetch = (_input, init) => {
      const body = JSON.parse(String(init?.body)) as {
        snippet: { position: number; resourceId: { videoId: string } };
      };
      const {
        snippet: {
          position,
          resourceId: { videoId },
        },
      } = body;
      inserted.push({ position, videoId });
      if (videoId === "missing") {
        return Promise.resolve(
          Response.json(
            {
              error: {
                code: 404,
                errors: [
                  { message: "Video not found.", reason: "videoNotFound" },
                ],
                message: "Video not found.",
              },
            },
            { status: 404 }
          )
        );
      }

      return Promise.resolve(Response.json({ id: "item-1" }));
    };

    const day = "2026-12-01";
    const result = await applyYoutubeOperations(
      "token",
      "playlist",
      [
        { kind: "insert", position: 0, videoId: "missing" },
        { kind: "insert", position: 1, videoId: "kept" },
      ],
      { day, searches: 0, writeUnits: 0 },
      day
    );
    assert.deepEqual(inserted, [
      { position: 0, videoId: "missing" },
      { position: 0, videoId: "kept" },
    ]);
    assert.equal(result.applied, 1);
    assert.equal(result.partial, false);
  });
});
