const SCHEME_PATTERN = /^[A-Za-z][A-Za-z\d+.-]*:/u;

const ASCII_TAB = 9;
const ASCII_LINE_FEED = 10;
const ASCII_CARRIAGE_RETURN = 13;
const ASCII_SPACE = 32;

const hasExplicitScheme = (value: string): boolean =>
  SCHEME_PATTERN.test(value);

const isC0ControlOrSpace = (code: number): boolean => code <= ASCII_SPACE;

const isAsciiTabOrNewline = (code: number): boolean =>
  code === ASCII_TAB ||
  code === ASCII_LINE_FEED ||
  code === ASCII_CARRIAGE_RETURN;

const stripAsciiTabAndNewlines = (value: string): string => {
  const kept: string[] = [];

  for (const character of value) {
    const code = character.codePointAt(0);
    if (code === undefined || !isAsciiTabOrNewline(code)) {
      kept.push(character);
    }
  }

  return kept.join("");
};

const trimC0ControlsAndSpaces = (value: string): string => {
  let start = 0;
  let end = value.length;

  while (start < end) {
    const code = value.codePointAt(start);
    if (code === undefined || !isC0ControlOrSpace(code)) {
      break;
    }
    start += 1;
  }

  while (end > start) {
    const code = value.codePointAt(end - 1);
    if (code === undefined || !isC0ControlOrSpace(code)) {
      break;
    }
    end -= 1;
  }

  return value.slice(start, end);
};

/** Strip URL-parser whitespace before scheme and path checks. */
const preprocessHref = (value: string): string =>
  trimC0ControlsAndSpaces(stripAsciiTabAndNewlines(value));

export const resolveSafeHref = (
  href: string
): { href: string; isExternal: boolean } | null => {
  const preprocessedHref = preprocessHref(href);
  const hrefWithSlashes = preprocessedHref.replaceAll("\\", "/");

  if (!hrefWithSlashes || hrefWithSlashes.startsWith("//")) {
    return null;
  }

  if (
    hrefWithSlashes.startsWith("#") ||
    hrefWithSlashes.startsWith("/") ||
    hrefWithSlashes.startsWith("./") ||
    hrefWithSlashes.startsWith("../")
  ) {
    return { href: hrefWithSlashes, isExternal: false };
  }

  if (!hasExplicitScheme(hrefWithSlashes)) {
    return { href: hrefWithSlashes, isExternal: false };
  }

  try {
    const parsedHref = new URL(hrefWithSlashes);
    if (!["http:", "https:", "mailto:"].includes(parsedHref.protocol)) {
      return null;
    }

    return {
      href: hrefWithSlashes,
      isExternal:
        parsedHref.protocol === "http:" || parsedHref.protocol === "https:",
    };
  } catch {
    return null;
  }
};
