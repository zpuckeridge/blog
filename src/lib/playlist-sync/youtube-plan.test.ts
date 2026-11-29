import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { planYoutubeOperations } from "@/lib/playlist-sync/youtube-plan";
import type {
  YoutubeOperation,
  YoutubePlaylistItem,
} from "@/lib/playlist-sync/youtube-plan";

const applyOperations = (
  current: readonly YoutubePlaylistItem[],
  operations: readonly YoutubeOperation[]
): string[] => {
  const working = current.map((item) => ({ ...item }));
  let pending = 0;
  for (const operation of operations) {
    if (operation.kind === "delete") {
      const index = working.findIndex(
        (item) => item.itemId === operation.itemId
      );
      if (index !== -1) {
        working.splice(index, 1);
      }
      continue;
    }

    if (operation.kind === "move") {
      const index = working.findIndex(
        (item) => item.itemId === operation.itemId
      );
      const [item] = index === -1 ? [] : working.splice(index, 1);
      if (item) {
        working.splice(operation.position, 0, item);
      }
      continue;
    }

    pending += 1;
    working.splice(operation.position, 0, {
      itemId: `inserted-${pending}`,
      videoId: operation.videoId,
    });
  }

  return working.map((item) => item.videoId);
};

const items = (...videoIds: string[]): YoutubePlaylistItem[] =>
  videoIds.map((videoId, index) => ({
    itemId: `item-${videoId}-${index}`,
    videoId,
  }));

describe("planYoutubeOperations", () => {
  it("leaves an ordered playlist alone", () => {
    const current = items("a", "b");
    assert.deepEqual(planYoutubeOperations(current, ["a", "b"]), []);
  });

  it("inserts, deletes, and reorders until the video ids match", () => {
    const cases: [YoutubePlaylistItem[], string[]][] = [
      [items("a"), ["a", "b"]],
      [items("a", "x", "b"), ["a", "b"]],
      [items("b", "a"), ["a", "b"]],
      [items("a", "c"), ["a", "b", "c"]],
      [items("a", "a"), ["a"]],
      [items("a"), ["a", "a"]],
      [[], ["a", "b"]],
      [items("a", "b"), []],
    ];

    for (const [current, desired] of cases) {
      const operations = planYoutubeOperations(current, desired);
      assert.deepEqual(applyOperations(current, operations), desired);
    }
  });
});
