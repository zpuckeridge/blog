import ContentThumbnail from "@/components/content-thumbnail";
import LinkWithIcon from "@/components/link-with-icon";
import type { Event } from "@/interfaces/content-item";
import { formatDirectusRelationList } from "@/lib/directus-relations";
import { formatEventVenue } from "@/lib/events";

const EventDetails = ({ event }: { event: Event }) => (
  <>
    {event.image && (
      <ContentThumbnail alt={event.title} assetId={event.image} />
    )}
    <div className="min-w-20 bg-neutral-100 px-3 py-1 dark:bg-neutral-900">
      <p className="text-sm text-muted-foreground">Venue</p>
      <p className="text-sm">{formatEventVenue(event)}</p>
    </div>

    {Array.isArray(event.with) && event.with.length > 0 && (
      <div className="min-w-20 bg-neutral-100 px-3 py-1 dark:bg-neutral-900">
        <p className="text-sm text-muted-foreground">With</p>
        <p className="text-sm">{formatDirectusRelationList(event.with)}</p>
      </div>
    )}

    {event.url && (
      <div className="min-w-20 bg-neutral-100 px-3 py-1 dark:bg-neutral-900">
        <p className="text-sm text-muted-foreground">Link</p>
        <p className="text-sm">
          <LinkWithIcon href={event.url} variant="default">
            Website
          </LinkWithIcon>
        </p>
      </div>
    )}

    {event.notes?.trim() && (
      <div className="min-w-20 max-w-full bg-neutral-100 px-3 py-1 dark:bg-neutral-900">
        <p className="text-sm text-muted-foreground">Notes</p>
        <p className="text-sm whitespace-pre-wrap">{event.notes.trim()}</p>
      </div>
    )}
  </>
);

export default EventDetails;
