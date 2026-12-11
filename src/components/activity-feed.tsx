import { useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import useSWR from "swr";

import {
  clusterActivityEvents,
  formatActivityTitle,
  formatActivityVisitLead,
  formatActivityVisitorLine,
  groupActivityEvents,
  summarizeActivityVisits,
} from "@/lib/activity-feed";
import type { ActivityCluster, ActivityEvent } from "@/lib/activity-feed";
import { siteLocale, titleSeparator } from "@/lib/site";
import { VIDEO_PATH_PREFIX } from "@/lib/video-paths";

interface ActivityFeedResponse {
  count: number;
  events: ActivityEvent[];
}

interface ActivityFeedProps {
  initialEvents: ActivityEvent[];
}

const fetcher = async (url: string): Promise<ActivityFeedResponse> => {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error("Activity feed unavailable");
  }
  return response.json() as Promise<ActivityFeedResponse>;
};

const ACTIVITY_LINK_CLASS =
  "text-foreground underline decoration-border underline-offset-2 transition-colors duration-150 ease-out hover:decoration-foreground";

const ActivityLink = ({
  children,
  href,
  title,
}: {
  children: ReactNode;
  href: string;
  title: string;
}) => {
  const external = href.startsWith("http");

  return (
    <a
      className={ACTIVITY_LINK_CLASS}
      href={href}
      rel={external ? "noopener noreferrer" : undefined}
      target={external ? "_blank" : undefined}
      title={title}
    >
      {children}
    </a>
  );
};

const ActivityCount = ({ count }: { count: number }) =>
  count > 1 ? (
    <span className="ml-1 inline-flex h-5 items-center bg-muted px-1 align-middle text-xs text-muted-foreground">
      ×{count}
    </span>
  ) : null;

const getListenedLabels = (event: ActivityEvent) => {
  const separatorIndex = event.title.lastIndexOf(titleSeparator);
  const track =
    event.artist || separatorIndex === -1
      ? event.title
      : event.title.slice(0, separatorIndex);
  const artist =
    event.artist ??
    (separatorIndex === -1
      ? null
      : event.title.slice(separatorIndex + titleSeparator.length));

  return { artist, track };
};

const ListenedActivityAction = ({
  count,
  event,
}: {
  count: number;
  event: ActivityEvent;
}) => {
  const { artist, track } = getListenedLabels(event);

  return (
    <span className="relative z-10 block min-w-0 text-muted-foreground">
      <span>listened to </span>
      {event.trackUrl ? (
        <ActivityLink href={event.trackUrl} title={track}>
          {track}
        </ActivityLink>
      ) : (
        <span>{track}</span>
      )}
      {artist ? (
        <>
          <span>, </span>
          {event.artistUrl ? (
            <ActivityLink href={event.artistUrl} title={artist}>
              {artist}
            </ActivityLink>
          ) : (
            <span>{artist}</span>
          )}
        </>
      ) : null}
      <ActivityCount count={count} />
    </span>
  );
};

const StandardActivityAction = ({
  count,
  event,
}: {
  count: number;
  event: ActivityEvent;
}) => {
  const title = formatActivityTitle(event.path, event.title, event.action);
  const isGatedVideo =
    event.action === "watched" && event.path.startsWith(VIDEO_PATH_PREFIX);

  return (
    <span className="relative z-10 block min-w-0 text-muted-foreground">
      <span>{event.action} </span>
      {isGatedVideo ? (
        <span>{title}</span>
      ) : (
        <ActivityLink href={event.path} title={title}>
          {title}
        </ActivityLink>
      )}
      <ActivityCount count={count} />
    </span>
  );
};

const ACTIVITY_TIME_FORMAT: Intl.DateTimeFormatOptions = {
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
  month: "short",
  year: "numeric",
};

const formatActivityTime = (iso: string) => {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  const time = date.toLocaleTimeString(siteLocale, {
    hour: ACTIVITY_TIME_FORMAT.hour,
    minute: ACTIVITY_TIME_FORMAT.minute,
  });
  const day = date.toLocaleDateString(siteLocale, {
    day: ACTIVITY_TIME_FORMAT.day,
    month: ACTIVITY_TIME_FORMAT.month,
    year: ACTIVITY_TIME_FORMAT.year,
  });
  return `${time.toUpperCase()}, ${day}`;
};

/** Formatted in the visitor's browser so it uses their time zone. */
const ActivityTime = ({ iso }: { iso: string }) => {
  const [label, setLabel] = useState<string | null>(null);
  // The Worker clock is not the visitor's time zone, so fill this in after hydration.
  // oxlint-disable-next-line react/set-state-in-effect -- client time zone
  useEffect(() => setLabel(formatActivityTime(iso)), [iso]);

  return (
    <time
      className="relative z-10 ml-auto shrink-0 whitespace-nowrap pl-2 text-xs tabular-nums text-muted-foreground/70"
      dateTime={iso}
      suppressHydrationWarning
    >
      {label ?? "\u00A0"}
    </time>
  );
};

/** Dot and grouped connector share x = centre of pl-6 timeline gutter (12px). */
const ACTIVITY_TIMELINE_DOT_CLASS =
  "absolute left-2 top-5 size-2 rounded-full bg-orange-500/80";
const ACTIVITY_TIMELINE_CONNECTOR_CLASS =
  "pointer-events-none absolute -left-[13px] top-[1.375rem] bottom-[calc((1lh+0.25rem)/2-3px)] w-2 rounded-bl-lg border-border border-b-2 border-l-2";

const ActivityAction = ({
  count = 1,
  event,
}: {
  count?: number;
  event: ActivityEvent;
}) => {
  if (event.action === "listened") {
    return <ListenedActivityAction count={count} event={event} />;
  }

  return <StandardActivityAction count={count} event={event} />;
};

const ActivityClusterRow = ({
  cluster,
  newEventIds,
}: {
  cluster: ActivityCluster;
  newEventIds: ReadonlySet<string>;
}) => {
  const [latest] = cluster.events;
  if (!latest) {
    return null;
  }

  const visitorLine = formatActivityVisitorLine(latest);
  const actionGroups = groupActivityEvents(cluster.events);

  return (
    <article
      className="group relative py-3 pl-6 transition-colors duration-150 ease-out"
      data-new={newEventIds.has(latest.id) ? "true" : undefined}
    >
      <span aria-hidden="true" className={ACTIVITY_TIMELINE_DOT_CLASS} />
      <div className="text-sm leading-6">
        <div className="relative">
          <span
            aria-hidden="true"
            className={ACTIVITY_TIMELINE_CONNECTOR_CLASS}
          />
          <span className="relative z-10 text-foreground">{visitorLine}</span>
          <ul className="relative z-10 mt-1 flex flex-col gap-0 pl-[3px]">
            {actionGroups.map(({ count, event }) => (
              <li
                className="relative flex items-baseline gap-1.5 py-0.5"
                key={event.id}
              >
                <ActivityAction count={count} event={event} />
                <ActivityTime iso={event.occurredAt} />
              </li>
            ))}
          </ul>
        </div>
      </div>
    </article>
  );
};

const ActivityVisitLine = ({
  events,
}: {
  events: readonly ActivityEvent[];
}) => {
  const summary = summarizeActivityVisits(events);
  if (!summary) {
    return null;
  }

  const { opened } = summary;
  const linkOpened =
    opened !== null &&
    !(opened.action === "watched" && opened.path.startsWith(VIDEO_PATH_PREFIX));

  return (
    <p className="mt-2 text-sm">
      {formatActivityVisitLead(summary)}
      {opened ? (
        <>
          {" "}
          Most opened:{" "}
          {linkOpened ? (
            <ActivityLink href={opened.path} title={opened.title}>
              {opened.title}
            </ActivityLink>
          ) : (
            opened.title
          )}
          .
        </>
      ) : null}
    </p>
  );
};

const ActivityFeed = ({ initialEvents }: ActivityFeedProps) => {
  const { data, error } = useSWR<ActivityFeedResponse>(
    "/api/activity/feed",
    fetcher,
    {
      dedupingInterval: 2000,
      fallbackData: { count: initialEvents.length, events: initialEvents },
      refreshInterval: 5000,
      revalidateOnFocus: true,
    }
  );
  const events = data?.events ?? initialEvents;
  const clusters = useMemo(() => clusterActivityEvents(events), [events]);
  const previousIds = useRef<Set<string> | null>(null);
  const [newEventIds, setNewEventIds] = useState<ReadonlySet<string>>(
    new Set()
  );

  useEffect(() => {
    const nextIds = new Set(events.map((event) => event.id));
    if (!previousIds.current) {
      previousIds.current = nextIds;
      return;
    }
    const previous = previousIds.current;
    const addedIds = new Set(
      events.filter((event) => !previous.has(event.id)).map((event) => event.id)
    );
    previousIds.current = nextIds;
    if (addedIds.size === 0) {
      return;
    }

    setNewEventIds(addedIds);
    const timeout = window.setTimeout(() => setNewEventIds(new Set()), 1600);
    return () => window.clearTimeout(timeout);
  }, [events]);

  let feedContent: ReactNode;
  if (error) {
    feedContent = (
      <p className="border-y border-dotted border-border py-6 text-sm text-muted-foreground">
        Activity is temporarily unavailable.
      </p>
    );
  } else if (clusters.length === 0) {
    feedContent = (
      <p className="border-y border-dotted border-border py-6 text-sm text-muted-foreground">
        No recent visits yet.
      </p>
    );
  } else {
    feedContent = (
      <div className="mt-4">
        {clusters.map((cluster) => (
          <ActivityClusterRow
            cluster={cluster}
            key={cluster.events[0]?.id ?? cluster.locationKey}
            newEventIds={newEventIds}
          />
        ))}
      </div>
    );
  }

  return (
    <div className="grid min-w-0 gap-10">
      <section aria-label="Recent visitor activity" className="min-w-0">
        <div className="mb-3">
          <h2 className="font-redaction text-xl">Recent visits</h2>
          <ActivityVisitLine events={events} />
        </div>

        {feedContent}
      </section>
    </div>
  );
};

export default ActivityFeed;
