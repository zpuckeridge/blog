import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  expandableListPreviewExpandedListClassName,
  expandableListPreviewFadeClassName,
  expandableListPreviewFadedListClassName,
  expandableListPreviewFades,
  expandableListPreviewListClassName,
  expandableListPreviewListClassNameFor,
} from "./expandable-list.ts";

const classTokens = (className: string): string[] => className.split(" ");

describe("expandableListPreviewListClassNameFor", () => {
  it("keeps lists of four or fewer shrink-to-content", () => {
    for (const count of [0, 1, 4]) {
      assert.equal(expandableListPreviewFades(count), false);
      const tokens = classTokens(expandableListPreviewListClassNameFor(count));
      assert.equal(tokens.includes("max-h-36"), true);
      assert.equal(tokens.includes("content-start"), true);
      assert.equal(tokens.includes("h-36"), false);
    }
  });

  it("fixes the window at 9rem when the fade is shown", () => {
    for (const count of [5, 6, 7]) {
      assert.equal(expandableListPreviewFades(count), true);
      const tokens = classTokens(expandableListPreviewListClassNameFor(count));
      assert.equal(tokens.includes("h-36"), true);
      assert.equal(tokens.includes("content-start"), true);
      assert.equal(tokens.includes("max-h-36"), false);
    }
  });
});

describe("expandable list preview frames", () => {
  it("keeps relative content-start on faded, short, and expanded lists", () => {
    for (const className of [
      expandableListPreviewFadedListClassName,
      expandableListPreviewListClassName,
      expandableListPreviewExpandedListClassName,
    ]) {
      const tokens = classTokens(className);
      assert.equal(tokens.includes("relative"), true);
      assert.equal(tokens.includes("content-start"), true);
    }
  });

  it("drops the preview height cap when a row is expanded", () => {
    const tokens = classTokens(expandableListPreviewExpandedListClassName);
    assert.equal(tokens.includes("h-36"), false);
    assert.equal(tokens.includes("max-h-36"), false);
  });

  it("starts the fade at the fourth row and runs to the window edge", () => {
    const tokens = classTokens(expandableListPreviewFadeClassName);
    assert.equal(tokens.includes("top-[4.5rem]"), true);
    assert.equal(tokens.includes("bottom-0"), true);
  });
});
