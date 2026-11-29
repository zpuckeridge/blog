export interface YoutubePlaylistItem {
  itemId: string;
  videoId: string;
}

export type YoutubeOperation =
  | { itemId: string; kind: "delete" }
  | { kind: "insert"; position: number; videoId: string }
  | { itemId: string; kind: "move"; position: number; videoId: string };

/**
 * Operations that turn `current` into `desiredVideoIds` when applied in order.
 * Inserts and moves use the playlist index after earlier operations.
 */
export const planYoutubeOperations = (
  current: readonly YoutubePlaylistItem[],
  desiredVideoIds: readonly string[]
): YoutubeOperation[] => {
  const working = current.map((item) => ({ ...item }));
  const operations: YoutubeOperation[] = [];

  for (
    let targetIndex = 0;
    targetIndex < desiredVideoIds.length;
    targetIndex += 1
  ) {
    const videoId = desiredVideoIds[targetIndex] ?? "";
    const found = working.findIndex(
      (item, index) => index >= targetIndex && item.videoId === videoId
    );

    if (found === targetIndex) {
      continue;
    }

    if (found === -1) {
      operations.push({ kind: "insert", position: targetIndex, videoId });
      working.splice(targetIndex, 0, {
        itemId: `pending:${targetIndex}:${videoId}`,
        videoId,
      });
      continue;
    }

    const [item] = working.splice(found, 1);
    if (!item) {
      continue;
    }

    working.splice(targetIndex, 0, item);
    operations.push({
      itemId: item.itemId,
      kind: "move",
      position: targetIndex,
      videoId: item.videoId,
    });
  }

  for (
    let index = working.length - 1;
    index >= desiredVideoIds.length;
    index -= 1
  ) {
    const extra = working[index];
    if (!extra || extra.itemId.startsWith("pending:")) {
      continue;
    }

    operations.push({ itemId: extra.itemId, kind: "delete" });
  }

  return operations;
};
