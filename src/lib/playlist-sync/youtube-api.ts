import { MIRROR_DESCRIPTION } from "@/lib/playlist-sync/config";
import {
  asRecord,
  asString,
  isYoutubeQuotaError,
  isYoutubeVideoNotFoundError,
  readResponseJson,
  serviceStatusError,
  youtubeQuotaError,
  youtubeVideoNotFoundError,
} from "@/lib/playlist-sync/http";
import {
  YOUTUBE_SEARCH_RESULTS,
  YOUTUBE_WRITE_DAILY_LIMIT,
} from "@/lib/playlist-sync/limits";
import { normaliseTitle } from "@/lib/playlist-sync/normalise";
import { quotaForDay, takeYoutubeWrites } from "@/lib/playlist-sync/quota";
import type {
  MatchCandidate,
  YoutubeQuotaState,
} from "@/lib/playlist-sync/types";
import {
  isOfficialAudio,
  isoDurationToMs,
  youtubeMatchFields,
} from "@/lib/playlist-sync/youtube-duration";
import type {
  YoutubeOperation,
  YoutubePlaylistItem,
} from "@/lib/playlist-sync/youtube-plan";

const YOUTUBE_API = "https://www.googleapis.com/youtube/v3";
const PAGE_CAP = 40;

const youtubeReadLimitError = (): Error =>
  new Error(
    `YouTube playlist has more than ${PAGE_CAP * 50} items; increase PAGE_CAP or trim the playlist.`
  );

const XML_ENTITY = /&(?:amp|quot|apos|lt|gt|#39);/gu;

const XML_ENTITY_TEXT: Record<string, string> = {
  "#39": "'",
  amp: "&",
  apos: "'",
  gt: ">",
  lt: "<",
  quot: '"',
};

/** One pass, so `&amp;lt;` stays `&lt;` and is not decoded again. */
const decodeXml = (value: string): string =>
  value.replaceAll(XML_ENTITY, (entity) => {
    const name = entity.slice(1, -1);
    return XML_ENTITY_TEXT[name] ?? entity;
  });

const errorReason = (body: unknown, reason: string): boolean => {
  const errors = asRecord(asRecord(body)?.error)?.errors;
  if (!Array.isArray(errors)) {
    return false;
  }

  return errors.some((entry) => asString(asRecord(entry)?.reason) === reason);
};

const quotaExceeded = (body: unknown): boolean =>
  errorReason(body, "quotaExceeded") || errorReason(body, "dailyLimitExceeded");

const youtubeHeaders = (accessToken: string): HeadersInit => ({
  Authorization: `Bearer ${accessToken}`,
  "Content-Type": "application/json",
});

const readYoutubeResponse = async (response: Response): Promise<unknown> => {
  const payload = await readResponseJson(response);
  if (
    (response.status === 403 || response.status === 429) &&
    quotaExceeded(payload)
  ) {
    throw youtubeQuotaError();
  }

  if (response.status === 404 && errorReason(payload, "videoNotFound")) {
    throw youtubeVideoNotFoundError();
  }

  if (!response.ok) {
    throw serviceStatusError("YouTube", response.status);
  }

  return payload;
};

const youtubeRead = async (
  url: string,
  accessToken: string,
  method: "DELETE" | "GET"
): Promise<unknown> => {
  const response = await fetch(url, {
    headers: youtubeHeaders(accessToken),
    method,
  });
  return readYoutubeResponse(response);
};

const youtubeWrite = async (
  url: string,
  accessToken: string,
  method: "POST" | "PUT",
  body: unknown
): Promise<unknown> => {
  const response = await fetch(url, {
    body: JSON.stringify(body),
    headers: youtubeHeaders(accessToken),
    method,
  });
  return readYoutubeResponse(response);
};

const snippetText = (
  snippet: Record<string, unknown> | null,
  key: string
): string => decodeXml(asString(snippet?.[key]) ?? "");

const candidateFromVideo = (
  id: string,
  title: string,
  channelTitle: string,
  durationMs: number | null
): MatchCandidate[] => {
  const fields = youtubeMatchFields(title, channelTitle);
  const officialAudio = isOfficialAudio(title, channelTitle);
  const primary: MatchCandidate = {
    artist: fields.artist,
    durationMs,
    id,
    isrc: null,
    officialAudio,
    title: fields.title,
  };
  if (normaliseTitle(fields.title) === normaliseTitle(title)) {
    return [primary];
  }

  return [
    primary,
    {
      ...primary,
      title,
    },
  ];
};

const searchResultIds = (body: unknown): string[] => {
  const items = asRecord(body)?.items;
  const ids: string[] = [];
  if (!Array.isArray(items)) {
    return ids;
  }

  for (const item of items) {
    const id = asString(asRecord(asRecord(item)?.id)?.videoId);
    if (id) {
      ids.push(id);
    }
  }

  return ids;
};

const candidatesFromVideos = (
  body: unknown,
  orderedIds: readonly string[]
): MatchCandidate[] => {
  const items = asRecord(body)?.items;
  const byId = new Map<string, MatchCandidate[]>();
  if (Array.isArray(items)) {
    for (const item of items) {
      const record = asRecord(item);
      const id = asString(record?.id);
      const snippet = asRecord(record?.snippet);
      if (!id || !snippet) {
        continue;
      }

      const duration = isoDurationToMs(
        asString(asRecord(record?.contentDetails)?.duration) ?? ""
      );
      byId.set(
        id,
        candidateFromVideo(
          id,
          snippetText(snippet, "title"),
          snippetText(snippet, "channelTitle"),
          duration
        )
      );
    }
  }

  const candidates: MatchCandidate[] = [];
  for (const id of orderedIds) {
    const found = byId.get(id);
    if (found) {
      candidates.push(...found);
    }
  }

  return candidates;
};

export const searchYoutubeTracks = async (
  accessToken: string,
  title: string,
  artist: string
): Promise<MatchCandidate[]> => {
  const url = new URL(`${YOUTUBE_API}/search`);
  url.searchParams.set("maxResults", String(YOUTUBE_SEARCH_RESULTS));
  url.searchParams.set("part", "snippet");
  url.searchParams.set("q", `${title} ${artist}`.slice(0, 200));
  url.searchParams.set("safeSearch", "none");
  url.searchParams.set("type", "video");
  url.searchParams.set("videoCategoryId", "10");
  const searchBody = await youtubeRead(url.toString(), accessToken, "GET");
  const ids = searchResultIds(searchBody);
  if (ids.length === 0) {
    return [];
  }

  const videos = new URL(`${YOUTUBE_API}/videos`);
  videos.searchParams.set("id", ids.join(","));
  videos.searchParams.set("part", "snippet,contentDetails");
  const videoBody = await youtubeRead(videos.toString(), accessToken, "GET");
  return candidatesFromVideos(videoBody, ids);
};

const itemFromPayload = (value: unknown): YoutubePlaylistItem | null => {
  const record = asRecord(value);
  const itemId = asString(record?.id);
  const snippet = asRecord(record?.snippet);
  const videoId =
    asString(asRecord(record?.contentDetails)?.videoId) ??
    asString(asRecord(snippet?.resourceId)?.videoId);
  if (!itemId || !videoId) {
    return null;
  }

  return { itemId, videoId };
};

const readYoutubePages = async (
  accessToken: string,
  playlistId: string,
  pageToken: string | null,
  items: YoutubePlaylistItem[],
  pages: number
): Promise<YoutubePlaylistItem[]> => {
  if (pages >= PAGE_CAP) {
    throw youtubeReadLimitError();
  }

  const url = new URL(`${YOUTUBE_API}/playlistItems`);
  url.searchParams.set("maxResults", "50");
  url.searchParams.set("part", "snippet,contentDetails");
  url.searchParams.set("playlistId", playlistId);
  if (pageToken) {
    url.searchParams.set("pageToken", pageToken);
  }

  const body = asRecord(await youtubeRead(url.toString(), accessToken, "GET"));
  const page = body?.items;
  if (Array.isArray(page)) {
    for (const item of page) {
      const parsed = itemFromPayload(item);
      if (parsed) {
        items.push(parsed);
      }
    }
  }

  const next = asString(body?.nextPageToken);
  if (!next) {
    return items;
  }

  if (pages + 1 >= PAGE_CAP) {
    throw youtubeReadLimitError();
  }

  return readYoutubePages(accessToken, playlistId, next, items, pages + 1);
};

export const readYoutubeItems = (
  accessToken: string,
  playlistId: string
): Promise<YoutubePlaylistItem[]> =>
  readYoutubePages(accessToken, playlistId, null, [], 0);

export const createYoutubePlaylist = async (
  accessToken: string,
  name: string
): Promise<string> => {
  const url = new URL(`${YOUTUBE_API}/playlists`);
  url.searchParams.set("part", "snippet,status");
  const body = await youtubeWrite(url.toString(), accessToken, "POST", {
    snippet: { description: MIRROR_DESCRIPTION, title: name },
    status: { privacyStatus: "private" },
  });
  const id = asString(asRecord(body)?.id);
  if (!id) {
    throw serviceStatusError("YouTube", 502);
  }

  return id;
};

export const readYoutubePlaylistTitle = async (
  accessToken: string,
  playlistId: string
): Promise<string | null> => {
  const url = new URL(`${YOUTUBE_API}/playlists`);
  url.searchParams.set("id", playlistId);
  url.searchParams.set("part", "snippet");
  const body = asRecord(await youtubeRead(url.toString(), accessToken, "GET"));
  const items = body?.items;
  const first = Array.isArray(items) ? asRecord(items[0]) : null;
  const title = snippetText(asRecord(first?.snippet), "title");
  return title.length > 0 ? title : null;
};

export const renameYoutubePlaylist = async (
  accessToken: string,
  playlistId: string,
  name: string
): Promise<void> => {
  const url = new URL(`${YOUTUBE_API}/playlists`);
  url.searchParams.set("part", "snippet");
  await youtubeWrite(url.toString(), accessToken, "PUT", {
    id: playlistId,
    snippet: { description: MIRROR_DESCRIPTION, title: name },
  });
};

const applyOperation = (
  accessToken: string,
  playlistId: string,
  operation: YoutubeOperation
): Promise<unknown> => {
  if (operation.kind === "delete") {
    const url = new URL(`${YOUTUBE_API}/playlistItems`);
    url.searchParams.set("id", operation.itemId);
    return youtubeRead(url.toString(), accessToken, "DELETE");
  }

  const url = new URL(`${YOUTUBE_API}/playlistItems`);
  url.searchParams.set("part", "snippet");
  const snippet = {
    playlistId,
    position: operation.position,
    resourceId: { kind: "youtube#video", videoId: operation.videoId },
  };

  if (operation.kind === "insert") {
    return youtubeWrite(url.toString(), accessToken, "POST", { snippet });
  }

  return youtubeWrite(url.toString(), accessToken, "PUT", {
    id: operation.itemId,
    snippet,
  });
};

/**
 * Later inserts were planned as if this video occupied `position`.
 * Skipping it pulls those positions forward by one.
 */
const shiftLaterPositions = (
  operations: YoutubeOperation[],
  start: number,
  position: number
): void => {
  for (let index = start; index < operations.length; index += 1) {
    const operation = operations[index];
    if (!operation || operation.kind === "delete") {
      continue;
    }

    if (operation.position > position) {
      operation.position -= 1;
    }
  }
};

const applyYoutubeAt = async (
  accessToken: string,
  playlistId: string,
  operations: YoutubeOperation[],
  index: number,
  quota: YoutubeQuotaState,
  day: string,
  applied: number
): Promise<{ applied: number; partial: boolean; quota: YoutubeQuotaState }> => {
  const operation = operations[index];
  if (!operation) {
    return { applied, partial: false, quota };
  }

  const next = takeYoutubeWrites(quota, day);
  if (!next.allowed) {
    return { applied, partial: true, quota };
  }

  try {
    await applyOperation(accessToken, playlistId, operation);
  } catch (error) {
    if (isYoutubeQuotaError(error)) {
      return {
        applied,
        partial: true,
        quota: {
          ...quotaForDay(quota, day),
          writeUnits: YOUTUBE_WRITE_DAILY_LIMIT,
        },
      };
    }

    if (isYoutubeVideoNotFoundError(error) && operation.kind === "insert") {
      shiftLaterPositions(operations, index + 1, operation.position);
      return applyYoutubeAt(
        accessToken,
        playlistId,
        operations,
        index + 1,
        next.quota,
        day,
        applied
      );
    }

    throw error;
  }

  return applyYoutubeAt(
    accessToken,
    playlistId,
    operations,
    index + 1,
    next.quota,
    day,
    applied + 1
  );
};

export const applyYoutubeOperations = (
  accessToken: string,
  playlistId: string,
  operations: readonly YoutubeOperation[],
  quota: YoutubeQuotaState,
  day: string
): Promise<{ applied: number; partial: boolean; quota: YoutubeQuotaState }> =>
  applyYoutubeAt(
    accessToken,
    playlistId,
    operations.map((operation) => ({ ...operation })),
    0,
    quota,
    day,
    0
  );
