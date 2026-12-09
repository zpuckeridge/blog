import { compareDesc } from "date-fns";
import { useCallback, useState } from "react";

import WatchedTitleDetails from "@/components/watched-title-details";
import type { Movie } from "@/interfaces/content-item";
import {
  expandableListDetailsClassName,
  expandableListGridClassName,
  expandableListItemClassName,
  expandableListItemExpandedClassName,
  expandableListMetaClassName,
  expandableListPreviewFadeClassName,
  expandableListPreviewFades,
  expandableListPreviewListClassNameFor,
  expandableListSectionHeaderClassName,
  expandableListSectionHeaderMainClassName,
  expandableListSectionLinkClassName,
  expandableListTitleClassName,
  expandableListTriggerClassName,
} from "@/lib/expandable-list";
import { formatDdMmYy } from "@/lib/format-in-brisbane";

const PREVIEW_LIMIT = 7;

interface WatchedPreviewProps {
  href: string;
  items: Movie[];
  label: string;
}

const WatchedPreview = ({ href, items, label }: WatchedPreviewProps) => {
  const sortedItems = items.toSorted((a, b) =>
    compareDesc(new Date(a.date_created), new Date(b.date_created))
  );
  const previewItems = sortedItems.slice(0, PREVIEW_LIMIT);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const handleToggle = useCallback((e: React.MouseEvent<HTMLButtonElement>) => {
    const id = e.currentTarget.dataset.id ?? "";
    setExpandedId((prev) => (prev === id ? null : id));
  }, []);

  return (
    <div className="space-y-2">
      <div className={expandableListGridClassName}>
        <div className={expandableListSectionHeaderClassName}>
          <div className={expandableListSectionHeaderMainClassName}>
            <p className="shrink-0 text-muted-foreground text-sm">{label}</p>
            <hr className="min-w-0 flex-1 border-dotted border-border" />
          </div>
          <a className={expandableListSectionLinkClassName} href={href}>
            See all {sortedItems.length}
          </a>
        </div>
        <div
          className={expandableListPreviewListClassNameFor(previewItems.length)}
        >
          {previewItems.map((item: Movie) => {
            const title = item.title.trim();
            const isExpanded = expandedId === item.id.toString();
            return (
              <div
                className={`${expandableListItemClassName} ${isExpanded ? expandableListItemExpandedClassName : ""}`}
                key={item.id}
              >
                <button
                  aria-expanded={isExpanded}
                  className={expandableListTriggerClassName}
                  data-id={item.id.toString()}
                  onClick={handleToggle}
                  type="button"
                >
                  <p className={expandableListTitleClassName}>{title}</p>
                  <p
                    className={`${expandableListMetaClassName} text-muted-foreground`}
                  >
                    {formatDdMmYy(item.date_created)}
                  </p>
                </button>
                <div
                  className={`${expandableListDetailsClassName} overflow-hidden transition-all duration-200 ease-in-out ${
                    isExpanded ? "max-h-40 opacity-100" : "max-h-0 opacity-0"
                  }`}
                >
                  <div className="flex flex-row flex-wrap gap-1">
                    <WatchedTitleDetails item={item} />
                  </div>
                </div>
              </div>
            );
          })}
          {expandableListPreviewFades(previewItems.length) ? (
            <div className={expandableListPreviewFadeClassName} />
          ) : null}
        </div>
      </div>
    </div>
  );
};

export default WatchedPreview;
