const YOUTUBE_ID = /^[\w-]{11}$/u;

export const YOUTUBE_IFRAME_ALLOW =
  "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share";

export const youtubeEmbedUrl = (
  videoId: string,
  options?: { autoplay?: boolean }
): string | null => {
  if (!YOUTUBE_ID.test(videoId)) {
    return null;
  }

  const url = new URL(
    `https://www.youtube-nocookie.com/embed/${encodeURIComponent(videoId)}`
  );
  if (options?.autoplay) {
    url.searchParams.set("autoplay", "1");
  }
  return url.toString();
};

export const youtubeThumbnailUrl = (videoId: string): string | null => {
  if (!YOUTUBE_ID.test(videoId)) {
    return null;
  }

  return `https://i.ytimg.com/vi/${encodeURIComponent(videoId)}/hqdefault.jpg`;
};

export const youtubePlayLabel = (title: string): string => {
  const trimmed = title.trim();
  return trimmed ? `Play video: ${trimmed}` : "Play video";
};

export const youtubeFacadeDataset = (
  videoId: string,
  title: string,
  deferred?: boolean
): Record<string, string | undefined> => ({
  "data-youtube-deferred": deferred ? "true" : undefined,
  "data-youtube-facade": "true",
  "data-youtube-title": title,
  "data-youtube-video-id": videoId,
});

export const youtubeIframeProps = (
  title: string,
  src: string
): {
  allow: string;
  allowFullScreen: true;
  className: string;
  referrerPolicy: "strict-origin-when-cross-origin";
  src: string;
  title: string;
} => ({
  allow: YOUTUBE_IFRAME_ALLOW,
  allowFullScreen: true,
  className: "absolute inset-0 size-full border-0",
  referrerPolicy: "strict-origin-when-cross-origin",
  src,
  title,
});

export const applyYoutubeIframe = (
  iframe: HTMLIFrameElement,
  { src, title }: { src: string; title: string }
): void => {
  const props = youtubeIframeProps(title, src);
  iframe.allow = props.allow;
  iframe.allowFullscreen = props.allowFullScreen;
  iframe.className = props.className;
  iframe.referrerPolicy = props.referrerPolicy;
  iframe.src = props.src;
  iframe.title = props.title;
};

export const activateYoutubeFacade = (shell: HTMLElement): void => {
  if (shell.dataset.youtubeActivated === "true") {
    return;
  }

  const videoId = shell.dataset.youtubeVideoId ?? "";
  const title = shell.dataset.youtubeTitle?.trim() || "Video";
  const src = youtubeEmbedUrl(videoId, { autoplay: true });
  if (!src) {
    return;
  }

  shell.dataset.youtubeActivated = "true";
  shell.replaceChildren();
  const iframe = document.createElement("iframe");
  applyYoutubeIframe(iframe, { src, title });
  shell.append(iframe);
};

export const wireYoutubeFacades = (root: ParentNode = document): void => {
  for (const node of root.querySelectorAll(
    "[data-youtube-facade][data-youtube-deferred]:not([data-youtube-wired])"
  )) {
    if (!(node instanceof HTMLElement)) {
      continue;
    }

    node.dataset.youtubeWired = "true";
    const button = node.querySelector("button");
    if (!(button instanceof HTMLButtonElement)) {
      continue;
    }

    button.addEventListener("click", () => {
      activateYoutubeFacade(node);
    });
  }
};
