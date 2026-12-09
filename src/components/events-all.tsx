import { useCallback, useState } from "react";

import EventDetails from "@/components/event-details";
import ExpandableListItem from "@/components/expandable-list-item";
import type { Event } from "@/interfaces/content-item";
import { partitionEventsByToday } from "@/lib/events";
import {
  expandableListGridClassName,
  expandableListItemsClassName,
  expandableListMetaClassName,
  expandableListSectionHeaderMainClassName,
  expandableListYearGroupsClassName,
  expandableListYearHeaderClassName,
  expandableListYearPageClassName,
} from "@/lib/expandable-list";
import { formatDdMmYy } from "@/lib/format-in-brisbane";

const EventsSection = ({
  events,
  expandedEvent,
  label,
  onToggle,
}: {
  events: Event[];
  expandedEvent: string | null;
  label: string;
  onToggle: (e: React.MouseEvent<HTMLButtonElement>) => void;
}) => {
  if (events.length === 0) {
    return null;
  }

  return (
    <div className={expandableListGridClassName}>
      <div className={expandableListYearHeaderClassName}>
        <div className={expandableListSectionHeaderMainClassName}>
          <p className="shrink-0 text-muted-foreground text-sm">
            {events.length}
          </p>
          <hr className="min-w-0 flex-1 border-dotted border-border" />
        </div>
        <p
          className={`${expandableListMetaClassName} text-muted-foreground text-sm`}
        >
          {label}
        </p>
      </div>
      <div className={expandableListItemsClassName}>
        {events.map((event: Event) => {
          const isExpanded = expandedEvent === event.id.toString();
          return (
            <ExpandableListItem
              contentClassName="flex flex-row flex-wrap gap-1"
              date={formatDdMmYy(event.date)}
              expandedDetailsClassName="max-h-48 opacity-100"
              id={event.id.toString()}
              isExpanded={isExpanded}
              key={event.id}
              onToggle={onToggle}
              title={event.title}
            >
              <EventDetails event={event} />
            </ExpandableListItem>
          );
        })}
      </div>
    </div>
  );
};

const EventsAll = ({ events }: { events: Event[] }) => {
  const { past, upcoming } = partitionEventsByToday(events);
  const [expandedEvent, setExpandedEvent] = useState<string | null>(null);

  const handleToggle = useCallback((e: React.MouseEvent<HTMLButtonElement>) => {
    const id = e.currentTarget.dataset.id ?? "";
    setExpandedEvent((prev) => (prev === id ? null : id));
  }, []);

  return (
    <div className={expandableListYearPageClassName}>
      <h1 className="font-redaction text-black text-xl dark:text-white">
        Events
      </h1>

      <div className={expandableListYearGroupsClassName}>
        <EventsSection
          events={upcoming}
          expandedEvent={expandedEvent}
          label="Upcoming"
          onToggle={handleToggle}
        />
        <EventsSection
          events={past}
          expandedEvent={expandedEvent}
          label="Past"
          onToggle={handleToggle}
        />
      </div>
    </div>
  );
};

export default EventsAll;
