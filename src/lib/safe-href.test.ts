import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { resolveSafeHref } from "./safe-href.ts";

describe("resolveSafeHref", () => {
  it("rejects javascript and data urls", () => {
    assert.equal(resolveSafeHref(["javascript", "alert(1)"].join(":")), null);
    assert.equal(resolveSafeHref("data:text/html,hi"), null);
    assert.equal(resolveSafeHref(["JavaScript", "alert(1)"].join(":")), null);
  });

  it("rejects a scheme split by tab, newline, or carriage return", () => {
    assert.equal(resolveSafeHref("java\nscript:alert(1)"), null);
    assert.equal(resolveSafeHref("java\tscript:alert(1)"), null);
    assert.equal(resolveSafeHref("java\rscript:alert(1)"), null);
  });

  it("rejects a leading control character before javascript", () => {
    assert.equal(resolveSafeHref("\u0000javascript:alert(1)"), null);
    assert.equal(resolveSafeHref("\njavascript:alert(1)"), null);
  });

  it("rejects protocol-relative urls written with a backslash", () => {
    assert.equal(resolveSafeHref("/\\evil.com"), null);
    assert.equal(resolveSafeHref(" /\\evil.com"), null);
    assert.equal(resolveSafeHref("\\\\evil.com"), null);
    assert.equal(resolveSafeHref("//evil.com"), null);
  });

  it("treats a single leading backslash as a same-origin path", () => {
    assert.deepEqual(resolveSafeHref("\\evil.com"), {
      href: "/evil.com",
      isExternal: false,
    });
  });

  it("allows an https url as an external link", () => {
    assert.deepEqual(resolveSafeHref("https://example.com/a"), {
      href: "https://example.com/a",
      isExternal: true,
    });
  });

  it("allows mailto without marking it external", () => {
    assert.deepEqual(resolveSafeHref("mailto:a@b.c"), {
      href: "mailto:a@b.c",
      isExternal: false,
    });
  });

  it("keeps fragment and relative paths internal", () => {
    assert.deepEqual(resolveSafeHref("/about"), {
      href: "/about",
      isExternal: false,
    });
    assert.deepEqual(resolveSafeHref("./a"), {
      href: "./a",
      isExternal: false,
    });
    assert.deepEqual(resolveSafeHref("../a"), {
      href: "../a",
      isExternal: false,
    });
    assert.deepEqual(resolveSafeHref("#part"), {
      href: "#part",
      isExternal: false,
    });
  });

  it("rejects blank and protocol-relative hrefs", () => {
    assert.equal(resolveSafeHref(""), null);
    assert.equal(resolveSafeHref("//"), null);
  });
});
