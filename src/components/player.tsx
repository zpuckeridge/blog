import { useEffect, useRef, useState } from "react";
import type { ComponentProps } from "react";

import { cn } from "@/lib/utils";
import {
  describeMuxEmbed,
  extractYoutubeVideoId,
  toMuxHlsUrl,
} from "@/lib/video-source";
import type { MuxEmbed } from "@/lib/video-source";
import {
  loadVideoJsPlayer,
  muxEmbedDataset,
  VIDEO_ACCENT,
} from "@/lib/videojs-player";
import {
  youtubeEmbedUrl,
  youtubeFacadeDataset,
  youtubeIframeProps,
  youtubePlayLabel,
  youtubeThumbnailUrl,
} from "@/lib/youtube-facade";

const playerShell = "relative aspect-[16/9] w-full shrink-0 overflow-hidden";

const YoutubePlayOverlay = () => (
  <span
    aria-hidden
    className="pointer-events-none absolute inset-0 grid place-items-center bg-black/15 transition-colors duration-200 group-hover:bg-black/25 group-focus-visible:bg-black/25"
  >
    <span className="grid size-14 place-items-center rounded-full bg-white/95 text-neutral-950 shadow-sm ring-1 ring-black/10 dark:bg-neutral-950/95 dark:text-white dark:ring-white/15">
      <svg
        aria-hidden
        className="ml-0.5 size-6"
        viewBox="0 0 24 24"
        fill="currentColor"
      >
        <path d="M8 5.14v14.72a1 1 0 0 0 1.5.86l11.04-6.36a1 1 0 0 0 0-1.72L9.5 4.28A1 1 0 0 0 8 5.14Z" />
      </svg>
    </span>
  </span>
);

const YoutubeIframe = ({ src, title }: { src: string; title: string }) => {
  const iframe = youtubeIframeProps(title, src);
  return (
    // oxlint-disable-next-line react/iframe-missing-sandbox, react-doctor/iframe-missing-sandbox -- third-party embeds need the same capabilities as the YouTube player
    <iframe
      allow={iframe.allow}
      allowFullScreen={iframe.allowFullScreen}
      className={iframe.className}
      referrerPolicy={iframe.referrerPolicy}
      src={iframe.src}
      title={iframe.title}
    />
  );
};

const YoutubeFacade = ({
  className,
  deferred,
  onActivate,
  title,
  videoId,
}: {
  className?: string;
  deferred?: boolean;
  onActivate?: () => void;
  title: string;
  videoId: string;
}) => {
  const thumbnail = youtubeThumbnailUrl(videoId);
  if (!thumbnail) {
    return null;
  }

  const label = youtubePlayLabel(title);

  return (
    <div
      className={cn(playerShell, className)}
      {...youtubeFacadeDataset(videoId, title, deferred)}
    >
      <button
        aria-label={label}
        className="group absolute inset-0 size-full cursor-pointer border-0 bg-neutral-950 p-0 text-left"
        onClick={onActivate}
        type="button"
      >
        <img
          alt=""
          className="absolute inset-0 size-full object-cover"
          decoding="async"
          height={360}
          loading="lazy"
          src={thumbnail}
          width={640}
        />
        <YoutubePlayOverlay />
      </button>
    </div>
  );
};

/** Placeholder upgraded by `initPostEnhancements` on timeline posts. */
export const DeferredYoutubeFrame = ({
  className,
  title,
  videoId,
}: {
  className?: string;
  title: string;
  videoId: string;
}) => (
  <YoutubeFacade
    className={className}
    deferred
    title={title}
    videoId={videoId}
  />
);

const YoutubeEmbed = ({
  className,
  title,
  videoId,
}: {
  className?: string;
  title: string;
  videoId: string;
}) => {
  const shellRef = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(false);
  const src = youtubeEmbedUrl(videoId, { autoplay: true });

  useEffect(() => {
    const shell = shellRef.current?.closest<HTMLElement>(
      "[data-youtube-facade]"
    );
    if (shell?.dataset.youtubeActivated === "true") {
      setActive(true);
    }
  }, []);

  if (active && src) {
    return (
      <div className={cn(playerShell, className)} ref={shellRef}>
        <YoutubeIframe src={src} title={title} />
      </div>
    );
  }

  return (
    <div ref={shellRef}>
      <YoutubeFacade
        className={className}
        onActivate={() => {
          setActive(true);
        }}
        title={title}
        videoId={videoId}
      />
    </div>
  );
};

/** Non-Mux iframe. Kept in this file so the sandbox exception stays with the YouTube embed. */
export const ExternalIframe = ({
  className,
  src,
  style,
  title,
  ...props
}: ComponentProps<"iframe">) => (
  // oxlint-disable-next-line react/iframe-missing-sandbox, react-doctor/iframe-missing-sandbox -- third-party embeds need the same capabilities as the YouTube player
  <iframe
    className={className}
    src={src}
    style={style}
    title={title}
    {...props}
  />
);

/** Placeholder upgraded by `initPostEnhancements` on timeline posts. */
export const DeferredMuxFrame = ({
  className,
  embed,
}: {
  className?: string;
  embed: MuxEmbed;
}) => (
  <div className={cn(playerShell, className)}>
    <div
      className="absolute inset-0 size-full bg-neutral-950"
      {...muxEmbedDataset(embed)}
    />
  </div>
);

const VideoJsEmbed = ({
  embed,
  onPlay,
}: {
  embed: MuxEmbed;
  onPlay?: () => void;
}) => {
  const shellRef = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const hls = toMuxHlsUrl(embed.src);

  useEffect(() => {
    let cancelled = false;

    const load = async () => {
      await loadVideoJsPlayer();
      if (!cancelled) {
        setReady(true);
      }
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!ready) {
      return;
    }

    const media = shellRef.current?.querySelector("mux-video");
    if (!media || !onPlay) {
      return;
    }

    const handlePlay = () => {
      onPlay();
    };
    media.addEventListener("play", handlePlay);
    return () => {
      media.removeEventListener("play", handlePlay);
    };
  }, [onPlay, ready]);

  if (!ready || !hls) {
    return <div className="absolute inset-0 size-full bg-neutral-950" />;
  }

  return (
    <div className="absolute inset-0 size-full" ref={shellRef}>
      <video-player
        content-title={embed.title ?? undefined}
        poster={embed.poster ?? undefined}
      >
        <video-skin
          className="absolute inset-0 block size-full"
          style={
            { "--media-accent-color": VIDEO_ACCENT } as React.CSSProperties
          }
        >
          <mux-video
            autoPlay={embed.autoplay || undefined}
            crossOrigin="anonymous"
            loop={embed.loop || undefined}
            muted={embed.muted || undefined}
            playsInline
            poster-time={embed.posterTime ?? undefined}
            src={hls}
          />
          <mux-data metadata-video-title={embed.title ?? undefined} />
        </video-skin>
      </video-player>
    </div>
  );
};

const Player = ({
  className,
  deferMux = false,
  onPlay,
  src,
  title = "Video",
}: {
  className?: string;
  /** When true, timeline `initPostEnhancements` upgrades the embed. */
  deferMux?: boolean;
  onPlay?: () => void;
  src: string;
  title?: string;
}) => {
  const youtubeId = extractYoutubeVideoId(src);

  if (youtubeId) {
    if (deferMux) {
      return (
        <DeferredYoutubeFrame
          className={className}
          title={title}
          videoId={youtubeId}
        />
      );
    }

    return (
      <YoutubeEmbed className={className} title={title} videoId={youtubeId} />
    );
  }

  const described = describeMuxEmbed(src);
  if (!described) {
    return null;
  }

  const embed = { ...described, title };

  if (deferMux) {
    return <DeferredMuxFrame className={className} embed={embed} />;
  }

  return (
    <div className={cn(playerShell, className)}>
      <VideoJsEmbed embed={embed} onPlay={onPlay} />
    </div>
  );
};

export default Player;
