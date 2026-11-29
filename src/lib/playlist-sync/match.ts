import {
  DURATION_CLOSE_MS,
  DURATION_REJECT_MS,
} from "@/lib/playlist-sync/limits";
import {
  normaliseArtist,
  normaliseTitle,
  primaryArtist,
  titleLooksUnwanted,
} from "@/lib/playlist-sync/normalise";
import type { MatchCandidate, SourceTrack } from "@/lib/playlist-sync/types";

const MIN_ARTIST_OVERLAP = 4;
const TITLE_SCORE = 50;
const ARTIST_EXACT_SCORE = 40;
const ARTIST_OVERLAP_SCORE = 25;
const DURATION_CLOSE_SCORE = 10;
const DURATION_LOOSE_SCORE = 4;
const OFFICIAL_AUDIO_SCORE = 3;

interface ScoredCandidate {
  candidate: MatchCandidate;
  score: number;
}

const containsArtist = (haystack: string, needle: string): boolean =>
  needle.length >= MIN_ARTIST_OVERLAP &&
  (haystack.startsWith(`${needle} `) ||
    haystack.endsWith(` ${needle}`) ||
    haystack.includes(` ${needle} `));

const artistsAlign = (
  sourceArtist: string,
  candidateArtist: string
): "exact" | "overlap" | null => {
  const source = normaliseArtist(sourceArtist);
  const candidate = normaliseArtist(candidateArtist);
  if (!source || !candidate) {
    return null;
  }

  if (source === candidate) {
    return "exact";
  }

  const sourcePrimary = primaryArtist(sourceArtist);
  const candidatePrimary = primaryArtist(candidateArtist);
  if (sourcePrimary.length > 0 && sourcePrimary === candidatePrimary) {
    return "exact";
  }

  if (
    containsArtist(source, candidate) ||
    containsArtist(candidate, source) ||
    containsArtist(source, candidatePrimary) ||
    containsArtist(candidate, sourcePrimary)
  ) {
    return "overlap";
  }

  return null;
};

const durationScore = (
  sourceMs: number | null,
  candidateMs: number | null,
  artist: "exact" | "overlap"
): number | null => {
  if (sourceMs === null || candidateMs === null) {
    return artist === "exact" ? 0 : null;
  }

  const delta = Math.abs(sourceMs - candidateMs);
  if (delta > DURATION_REJECT_MS) {
    return null;
  }

  if (artist === "overlap" && delta > DURATION_CLOSE_MS) {
    return null;
  }

  return delta <= DURATION_CLOSE_MS
    ? DURATION_CLOSE_SCORE
    : DURATION_LOOSE_SCORE;
};

export const scoreCandidate = (
  source: Pick<SourceTrack, "artist" | "durationMs" | "title">,
  candidate: MatchCandidate
): number | null => {
  if (titleLooksUnwanted(source.title, candidate.title)) {
    return null;
  }

  if (normaliseTitle(source.title) !== normaliseTitle(candidate.title)) {
    return null;
  }

  const artist = artistsAlign(source.artist, candidate.artist);
  if (!artist) {
    return null;
  }

  const duration = durationScore(
    source.durationMs,
    candidate.durationMs,
    artist
  );
  if (duration === null) {
    return null;
  }

  const official = candidate.officialAudio ? OFFICIAL_AUDIO_SCORE : 0;
  const artistScore =
    artist === "exact" ? ARTIST_EXACT_SCORE : ARTIST_OVERLAP_SCORE;
  return TITLE_SCORE + artistScore + duration + official;
};

const isrcHit = (
  source: Pick<SourceTrack, "isrc">,
  candidates: readonly MatchCandidate[]
): MatchCandidate | null => {
  const isrc = source.isrc?.toUpperCase();
  if (!isrc) {
    return null;
  }

  return (
    candidates.find((candidate) => candidate.isrc?.toUpperCase() === isrc) ??
    null
  );
};

export const pickMatch = (
  source: Pick<SourceTrack, "artist" | "durationMs" | "isrc" | "title">,
  candidates: readonly MatchCandidate[],
  mode: "fuzzy" | "isrc"
): MatchCandidate | null => {
  if (mode === "isrc") {
    return isrcHit(source, candidates);
  }

  let best: ScoredCandidate | null = null;
  for (const candidate of candidates) {
    const score = scoreCandidate(source, candidate);
    if (score === null) {
      continue;
    }

    if (!best || score > best.score) {
      best = { candidate, score };
    }
  }

  return best?.candidate ?? null;
};

export const sameTrackOrder = (
  current: readonly string[],
  desired: readonly string[]
): boolean =>
  current.length === desired.length &&
  current.every((id, index) => id === desired[index]);

export const multisetDelta = (
  current: readonly string[],
  desired: readonly string[]
): { added: number; removed: number } => {
  const remaining = new Map<string, number>();
  for (const id of current) {
    remaining.set(id, (remaining.get(id) ?? 0) + 1);
  }

  let added = 0;
  for (const id of desired) {
    const count = remaining.get(id) ?? 0;
    if (count > 0) {
      remaining.set(id, count - 1);
    } else {
      added += 1;
    }
  }

  let removed = 0;
  for (const count of remaining.values()) {
    removed += count;
  }

  return { added, removed };
};
