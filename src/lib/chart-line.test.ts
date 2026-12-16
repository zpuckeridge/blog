import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { extendRunsToEdges } from "./chart-line.ts";

describe("extendRunsToEdges", () => {
  it("holds a late average flat back to the left edge", () => {
    const [line] = extendRunsToEdges(
      [["66.00,48.29", "78.00,49.00", "354.00,55.00"]],
      360
    );

    assert.equal(
      line,
      "0.00,48.29 66.00,48.29 78.00,49.00 354.00,55.00 360.00,55.00"
    );
  });

  it("leaves a gap in the middle and still meets both edges", () => {
    const lines = extendRunsToEdges(
      [
        ["66.00,10.00", "78.00,12.00"],
        ["210.00,20.00", "222.00,22.00"],
      ],
      360
    );

    assert.deepEqual(lines, [
      "0.00,10.00 66.00,10.00 78.00,12.00",
      "210.00,20.00 222.00,22.00 360.00,22.00",
    ]);
  });
});
