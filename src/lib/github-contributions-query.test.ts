import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { GITHUB_CONTRIBUTIONS_QUERY } from "@/lib/github-contributions-query";

describe("GitHub contributions query", () => {
  it("selects url on contribution nodes, which have no id field", () => {
    assert.match(
      GITHUB_CONTRIBUTIONS_QUERY,
      /nodes \{ url occurredAt commitCount \}/u
    );
    assert.match(GITHUB_CONTRIBUTIONS_QUERY, /nodes \{ url occurredAt \}/u);
    assert.doesNotMatch(GITHUB_CONTRIBUTIONS_QUERY, /nodes \{ id /u);
  });
});
