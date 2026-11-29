const ISO_DURATION =
  /^PT(?:(?<hours>\d+)H)?(?:(?<minutes>\d+)M)?(?:(?<seconds>\d+)S)?$/u;

export const isoDurationToMs = (value: string): number | null => {
  const match = ISO_DURATION.exec(value);
  if (!match?.groups) {
    return null;
  }

  const hours = Number(match.groups.hours ?? 0);
  const minutes = Number(match.groups.minutes ?? 0);
  const seconds = Number(match.groups.seconds ?? 0);
  if (![hours, minutes, seconds].every((part) => Number.isFinite(part))) {
    return null;
  }

  return ((hours * 60 + minutes) * 60 + seconds) * 1000;
};

export const isOfficialAudio = (
  title: string,
  channelTitle: string
): boolean => {
  const channel = channelTitle.trim();
  if (channel.endsWith(" - Topic")) {
    return true;
  }

  return /\bofficial audio\b|\bprovided to youtube\b/iu.test(title);
};

/**
 * YouTube titles are often "Artist - Song" or "Song (Official Audio)".
 * Topic channels put the artist in the channel name.
 */
export const youtubeMatchFields = (
  videoTitle: string,
  channelTitle: string
): { artist: string; title: string } => {
  const channel = channelTitle.trim();
  if (channel.endsWith(" - Topic")) {
    return {
      artist: channel.slice(0, -" - Topic".length).trim(),
      title: videoTitle,
    };
  }

  const parts = videoTitle.split(/\s+[-–—]\s+/u);
  const left = parts[0]?.trim() ?? "";
  const right = parts.slice(1).join(" - ").trim();
  if (left && right) {
    return { artist: left, title: right };
  }

  return { artist: channel, title: videoTitle };
};
