import { BRISBANE_TIME_ZONE } from "@/lib/format-in-brisbane";

const DECEMBER = 12;

const brisbaneMonth = new Intl.DateTimeFormat("en-US", {
  month: "numeric",
  timeZone: BRISBANE_TIME_ZONE,
});

const standardProfileAvatar = {
  appleTouchIconSrc: "/apple-touch-icon.png",
  faviconIcoSrc: "/favicon.ico",
  faviconPngSrc: "/favicon.png",
  src: "/avatar-2026-small.avif",
  zoomSrc: "/avatar-2026.avif",
} as const;

const decemberProfileAvatar = {
  appleTouchIconSrc: "/apple-touch-icon-santa.png",
  faviconIcoSrc: "/favicon-santa.ico",
  faviconPngSrc: "/favicon-santa.png",
  src: "/avatar-2026-santa-small.avif",
  zoomSrc: "/avatar-2026-santa.avif",
} as const;

export type ProfileAvatar =
  | typeof decemberProfileAvatar
  | typeof standardProfileAvatar;

/** Santa-hat portrait in December (Brisbane), the usual portrait the rest of the year. */
export const profileAvatar = (at: Date = new Date()): ProfileAvatar => {
  const month = Number(brisbaneMonth.format(at));
  if (month === DECEMBER) {
    return decemberProfileAvatar;
  }

  return standardProfileAvatar;
};
