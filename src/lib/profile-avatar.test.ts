import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { profileAvatar } from "@/lib/profile-avatar";

describe("profileAvatar", () => {
  it("uses the Santa hat portrait throughout December in Brisbane", () => {
    const firstMoment = profileAvatar(new Date("2026-11-30T14:00:00.000Z"));
    const lastMoment = profileAvatar(new Date("2026-12-31T13:59:00.000Z"));

    assert.equal(firstMoment.src, "/avatar-2026-santa-small.avif");
    assert.equal(firstMoment.zoomSrc, "/avatar-2026-santa.avif");
    assert.equal(firstMoment.faviconPngSrc, "/favicon-santa.png");
    assert.equal(lastMoment.appleTouchIconSrc, "/apple-touch-icon-santa.png");
    assert.equal(lastMoment.faviconIcoSrc, "/favicon-santa.ico");
  });

  it("uses the usual portrait outside December in Brisbane", () => {
    const before = profileAvatar(new Date("2026-11-30T13:59:00.000Z"));
    const after = profileAvatar(new Date("2026-12-31T14:00:00.000Z"));

    assert.equal(before.src, "/avatar-2026-small.avif");
    assert.equal(before.zoomSrc, "/avatar-2026.avif");
    assert.equal(after.faviconPngSrc, "/favicon.png");
    assert.equal(after.appleTouchIconSrc, "/apple-touch-icon.png");
    assert.equal(after.faviconIcoSrc, "/favicon.ico");
  });
});
