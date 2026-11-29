import {
  freshCachedMatch,
  logicalMatchKey,
  negativeMatch,
  positiveMatch,
  readMatch,
  writeMatch,
} from "@/lib/playlist-sync/kv";
import { pickMatch } from "@/lib/playlist-sync/match";
import type {
  MatchCandidate,
  SourceTrack,
  CachedMatch,
  PlaylistSyncKv,
} from "@/lib/playlist-sync/types";

export type MatchSearchResult = MatchCandidate[] | "quota";

export interface ResolvedServiceTrack {
  id: string | null;
  reason: "no-match" | "quota" | null;
}

export const resolveServiceTrack = async (
  kv: PlaylistSyncKv,
  memory: Map<string, CachedMatch>,
  service: "spotify" | "youtube",
  track: SourceTrack,
  now: number,
  search: (mode: "fuzzy" | "isrc") => Promise<MatchSearchResult>
): Promise<ResolvedServiceTrack> => {
  const textKey = logicalMatchKey(service, track, "fuzzy");
  const isrcKey =
    service === "spotify" ? logicalMatchKey(service, track, "isrc") : null;

  const cachedIsrc = freshCachedMatch(
    await readMatch(kv, memory, isrcKey),
    now
  );
  if (cachedIsrc?.serviceTrackId) {
    return { id: cachedIsrc.serviceTrackId, reason: null };
  }

  // An ISRC lookup beats a previous title miss. Title keys change when
  // duration shows up later; the ISRC key does not.
  if (isrcKey && track.isrc && !cachedIsrc) {
    const found = await search("isrc");
    if (found === "quota") {
      return { id: null, reason: "quota" };
    }

    const picked = pickMatch(track, found, "isrc");
    if (picked) {
      const match = positiveMatch(picked.id, now);
      await writeMatch(kv, memory, isrcKey, match);
      await writeMatch(kv, memory, textKey, match);
      return { id: picked.id, reason: null };
    }

    await writeMatch(kv, memory, isrcKey, negativeMatch(now));
  }

  const cachedText = freshCachedMatch(
    await readMatch(kv, memory, textKey),
    now
  );
  if (cachedText) {
    return {
      id: cachedText.serviceTrackId,
      reason: cachedText.serviceTrackId ? null : "no-match",
    };
  }

  const fuzzy = await search("fuzzy");
  if (fuzzy === "quota") {
    return { id: null, reason: "quota" };
  }

  const picked = pickMatch(track, fuzzy, "fuzzy");
  await writeMatch(
    kv,
    memory,
    textKey,
    picked ? positiveMatch(picked.id, now) : negativeMatch(now)
  );
  return picked
    ? { id: picked.id, reason: null }
    : { id: null, reason: "no-match" };
};
