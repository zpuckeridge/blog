/** Hold the first run flat to x=0 and the last run flat to the plot width. */
export const extendRunsToEdges = (
  runs: readonly (readonly string[])[],
  width: number
): string[] =>
  runs.map((run, runIndex) => {
    const drawn = [...run];
    if (runIndex === 0) {
      const y = drawn[0]?.split(",")[1];
      if (y) {
        drawn.unshift(`0.00,${y}`);
      }
    }
    if (runIndex === runs.length - 1) {
      const y = drawn.at(-1)?.split(",")[1];
      if (y) {
        drawn.push(`${width.toFixed(2)},${y}`);
      }
    }
    return drawn.join(" ");
  });
