const FEATURING = /\s*[([]\s*(?:feat|ft|featuring)\.?\s[^)\]]+[)\]]/giu;
const VERSION_TAGS =
  /\s*[([]\s*(?:remaster(?:ed)?(?:\s+\d{4})?|\d{4}\s+remaster(?:ed)?|radio edit|album version|single version|explicit|clean|official\s+(?:audio|video|music\s+video)|lyric\s+video|visuali[sz]er|audio)\s*[)\]]/giu;
const TRAILING_VERSION =
  /\s+[-–—]\s+(?:\d{4}\s+)?remaster(?:ed)?(?:\s+\d{4})?\s*$/iu;
const COMBINING_MARKS = /[\u0300-\u036F]/gu;
const NON_NAME = /[^\p{L}\p{N}]+/gu;
const REJECT_IF_ABSENT_FROM_SOURCE =
  /\b(?:karaoke|tribute|cover|nightcore|8d|sped up|slowed)\b/iu;

export const normaliseText = (value: string): string =>
  value
    .normalize("NFKD")
    .replaceAll(COMBINING_MARKS, "")
    .toLocaleLowerCase("en-AU")
    .replaceAll(NON_NAME, " ")
    .trim()
    .replaceAll(/\s+/gu, " ");

export const normaliseTitle = (value: string): string =>
  normaliseText(
    value
      .replaceAll(FEATURING, " ")
      .replaceAll(VERSION_TAGS, " ")
      .replace(TRAILING_VERSION, " ")
  );

export const normaliseArtist = (value: string): string => {
  const withoutFeat =
    value.split(/\s+(?:feat|ft|featuring)\.?\s+/iu)[0] ?? value;
  return normaliseText(withoutFeat).replace(/^the\s+/u, "");
};

/** Artist before a collaboration separator, used when full strings differ. */
export const primaryArtist = (value: string): string => {
  const withoutFeat =
    value.split(/\s+(?:feat|ft|featuring)\.?\s+/iu)[0] ?? value;
  const head = withoutFeat.split(/\s*(?:,|&|\sx\s)\s*/u)[0] ?? withoutFeat;
  return normaliseText(head).replace(/^the\s+/u, "");
};

export const normaliseIsrc = (
  value: string | null | undefined
): string | null => {
  if (!value) {
    return null;
  }

  const compact = value.toUpperCase().replaceAll(/[^A-Z0-9]/gu, "");
  return /^[A-Z]{2}[A-Z0-9]{3}\d{7}$/u.test(compact) ? compact : null;
};

export const titleLooksUnwanted = (
  sourceTitle: string,
  candidateTitle: string
): boolean =>
  REJECT_IF_ABSENT_FROM_SOURCE.test(candidateTitle) &&
  !REJECT_IF_ABSENT_FROM_SOURCE.test(sourceTitle);
