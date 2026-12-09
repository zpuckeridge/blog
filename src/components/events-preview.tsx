import { useCallback, useState } from "react";

import EventDetails from "@/components/event-details";
import type { Event } from "@/interfaces/content-item";
import { eventsPreviewList, partitionEventsByToday } from "@/lib/events";
import {
  expandableListDetailsClassName,
  expandableListGridClassName,
  expandableListItemClassName,
  expandableListItemExpandedClassName,
  expandableListItemsClassName,
  expandableListMetaClassName,
  expandableListSectionHeaderClassName,
  expandableListSectionHeaderMainClassName,
  expandableListSectionLinkClassName,
  expandableListTitleClassName,
  expandableListTriggerClassName,
} from "@/lib/expandable-list";
import { formatDdMmYy } from "@/lib/format-in-brisbane";

const EventsPreview = ({ events }: { events: Event[] }) => {
  const { past, upcoming } = partitionEventsByToday(events);
  const sortedEvents = [...upcoming, ...past];
  const previewEvents = eventsPreviewList(events);
  const [expandedEvent, setExpandedEvent] = useState<string | null>(null);

  const handleToggle = useCallback((e: React.MouseEvent<HTMLButtonElement>) => {
    const id = e.currentTarget.dataset.id ?? "";
    setExpandedEvent((prev) => (prev === id ? null : id));
  }, []);

  return (
    <div className="space-y-2">
      <div className={expandableListGridClassName}>
        <div className={expandableListSectionHeaderClassName}>
          <div className={expandableListSectionHeaderMainClassName}>
            <p className="shrink-0 text-muted-foreground text-sm">Events</p>
            <hr className="min-w-0 flex-1 border-dotted border-border" />
          </div>
          <a
            className={expandableListSectionLinkClassName}
            href="/about/events"
          >
            See all {sortedEvents.length}
          </a>
        </div>
        <div
          className={`${expandableListItemsClassName} relative h-36 overflow-hidden`}
        >
          {previewEvents.map((event: Event) => {
            const isExpanded = expandedEvent === event.id.toString();
            return (
              <div
                className={`${expandableListItemClassName} ${isExpanded ? expandableListItemExpandedClassName : ""}`}
                key={event.id}
              >
                <button
                  aria-expanded={isExpanded}
                  aria-label={`${event.title} - Click to ${isExpanded ? "hide" : "show"} details`}
                  className={expandableListTriggerClassName}
                  data-id={event.id.toString()}
                  onClick={handleToggle}
                  type="button"
                >
                  <p className={expandableListTitleClassName}>{event.title}</p>
                  <p
                    className={`${expandableListMetaClassName} text-muted-foreground`}
                  >
                    {formatDdMmYy(event.date)}
                  </p>
                </button>
                <div
                  className={`${expandableListDetailsClassName} overflow-hidden transition-all duration-200 ease-in-out ${
                    isExpanded ? "max-h-40 opacity-100" : "max-h-0 opacity-0"
                  }`}
                >
                  <div className="flex flex-row flex-wrap gap-1">
                    <EventDetails event={event} />
                  </div>
                </div>
              </div>
            );
          })}
          <div className="pointer-events-none absolute inset-x-0 bottom-0 z-40 h-20 bg-gradient-to-t from-white dark:from-background" />
        </div>
      </div>
    </div>
  );
};

export default EventsPreview;
