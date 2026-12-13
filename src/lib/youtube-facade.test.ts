import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  youtubeEmbedUrl,
  youtubePlayLabel,
  youtubeThumbnailUrl,
} from "./youtube-facade.ts";

describe("youtube embed URL", () => {
  it("uses the nocookie player without autoplay by default", () => {
    const id = "N6j-562xQSs";
    const embed = youtubeEmbedUrl(id);
    assert.ok(embed);
    const embedUrl = new URL(embed);
    assert.ok(embedUrl.hostname.endsWith("youtube-nocookie.com"));
    assert.ok(embedUrl.pathname.split("/").includes(id));
    assert.equal(embedUrl.search, "");

    assert.equal(youtubeEmbedUrl("not an id"), null);
  });

  it("adds autoplay when requested", () => {
    const id = "N6j-562xQSs";
    const embed = youtubeEmbedUrl(id, { autoplay: true });
    assert.ok(embed);
    const embedUrl = new URL(embed);
    assert.equal(embedUrl.searchParams.get("autoplay"), "1");
  });
});

describe("youtube thumbnail URL", () => {
  it("uses the standard hqdefault still", () => {
    const id = "N6j-562xQSs";
    assert.equal(
      youtubeThumbnailUrl(id),
      "https://i.ytimg.com/vi/N6j-562xQSs/hqdefault.jpg"
    );
    assert.equal(youtubeThumbnailUrl("bad"), null);
  });
});

describe("youtube play label", () => {
  it("includes the video title when present", () => {
    assert.equal(
      youtubePlayLabel("A Goofy Movie"),
      "Play video: A Goofy Movie"
    );
    assert.equal(youtubePlayLabel("  "), "Play video");
  });
});
