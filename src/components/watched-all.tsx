import { compareDesc } from "date-fns";
import { useCallback, useState } from "react";

import ExpandableListItem from "@/components/expandable-list-item";
import WatchedTitleDetails from "@/components/watched-title-details";
import type { Movie } from "@/interfaces/content-item";
import {
  expandableListGridClassName,
  expandableListItemsClassName,
  expandableListMetaClassName,
  expandableListSectionHeaderMainClassName,
  expandableListYearGroupsClassName,
  expandableListYearHeaderClassName,
  expandableListYearPageClassName,
} from "@/lib/expandable-list";
import { formatDdMm } from "@/lib/format-in-brisbane";
import { groupItemsByBrisbaneYear } from "@/lib/group-by-brisbane-year";

interface WatchedAllProps {
  items: Movie[];
  title: string;
}

const WatchedAll = ({ items, title }: WatchedAllProps) => {
  const itemsByYear = groupItemsByBrisbaneYear(
    items,
    (item) => item.date_created
  );

  const years = Object.keys(itemsByYear)
    .map(Number)
    .toSorted((a, b) => b - a);

  const [expandedId, setExpandedId] = useState<string | null>(null);

  const handleToggle = useCallback((e: React.MouseEvent<HTMLButtonElement>) => {
    const id = e.currentTarget.dataset.id ?? "";
    setExpandedId((prev) => (prev === id ? null : id));
  }, []);

  return (
    <div className={expandableListYearPageClassName}>
      <h1 className="font-redaction text-black text-xl dark:text-white">
        {title}
      </h1>

      <div className={expandableListYearGroupsClassName}>
        {years.map((year) => (
          <div className={expandableListGridClassName} key={year}>
            <div className={expandableListYearHeaderClassName}>
              <div className={expandableListSectionHeaderMainClassName}>
                <p className="shrink-0 text-muted-foreground text-sm">{year}</p>
                <hr className="min-w-0 flex-1 border-dotted border-border" />
              </div>
              <p
                className={`${expandableListMetaClassName} text-muted-foreground text-sm`}
              >
                {itemsByYear[year].length}
              </p>
            </div>
            <div className={expandableListItemsClassName}>
              {itemsByYear[year]
                .toSorted((a, b) =>
                  compareDesc(
                    new Date(a.date_created),
                    new Date(b.date_created)
                  )
                )
                .map((item: Movie) => {
                  const isExpanded = expandedId === item.id.toString();
                  return (
                    <ExpandableListItem
                      contentClassName="flex flex-row flex-wrap gap-1"
                      date={formatDdMm(item.date_created)}
                      expandedDetailsClassName="max-h-40 opacity-100"
                      id={item.id.toString()}
                      isExpanded={isExpanded}
                      key={item.id}
                      onToggle={handleToggle}
                      title={item.title.trim()}
                    >
                      <WatchedTitleDetails item={item} />
                    </ExpandableListItem>
                  );
                })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

export default WatchedAll;
