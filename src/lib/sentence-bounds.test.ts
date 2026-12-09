import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { sentenceBounds } from "./sentence-bounds.ts";

const cited = (prose: string, referenceAt = prose.length): string => {
  const { start, end } = sentenceBounds(prose, referenceAt);
  return prose.slice(start, end);
};

describe("sentenceBounds", () => {
  it("covers the sentence when a closing quote sits against the reference", () => {
    assert.equal(
      cited('He wrote "a full sentence."'),
      'He wrote "a full sentence."'
    );
  });

  it("covers the sentence when a curly quote sits against the reference", () => {
    assert.equal(
      cited("He wrote “a full sentence.”"),
      "He wrote “a full sentence.”"
    );
  });

  it("keeps the opening quote with the cited sentence", () => {
    assert.equal(
      cited('Earlier one. "Second sentence."'),
      '"Second sentence."'
    );
  });

  it("leaves the previous sentence’s closing quote behind", () => {
    assert.equal(cited('Earlier one." Second sentence.'), "Second sentence.");
  });

  it("includes a closing quote that follows the reference", () => {
    const prose = 'He wrote "a full sentence."';
    assert.equal(cited(prose, prose.length - 1), prose);
  });

  it("includes a closing parenthesis glued to the sentence", () => {
    assert.equal(cited("See (the end.)"), "See (the end.)");
  });

  it("ends a plain sentence on its punctuation", () => {
    assert.equal(cited("First sentence. Second sentence."), "Second sentence.");
  });

  it("covers a sentence when the reference sits in the middle", () => {
    const prose = 'He said "hello" and left.';
    assert.equal(cited(prose, prose.indexOf(" and")), prose);
  });

  it("stops before the following sentence", () => {
    assert.equal(cited('Say "hi." Then go on.'), "Then go on.");
  });
});
