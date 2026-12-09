const expandableListGridBaseClassName =
  "grid min-w-0 grid-cols-[minmax(0,1fr)_minmax(5ch,max-content)] gap-x-4 overflow-hidden px-1";

export const expandableListGridClassName = `${expandableListGridBaseClassName} gap-y-4`;

export const expandableListYearHeaderClassName =
  "col-span-full -mx-1 grid grid-cols-subgrid items-center px-1";

export const expandableListYearGroupsClassName = "flex w-full flex-col gap-4";

export const expandableListYearPageClassName = "space-y-4";

export const expandableListSectionHeaderClassName =
  "col-span-full -mx-1 grid grid-cols-subgrid items-center px-1";

export const expandableListSectionHeaderMainClassName =
  "flex min-w-0 items-center gap-2";

export const expandableListItemsClassName =
  "col-span-full grid min-w-0 grid-cols-subgrid gap-y-1 overflow-hidden text-sm";

/** Rows that stay solid. A shorter preview has no gradient. */
export const expandableListPreviewSolidRowCount = 4;

export const expandableListPreviewListClassName = `${expandableListItemsClassName} relative max-h-36 content-start`;

/** Fixed 9rem window so the fade's opaque end sits on the clip, not a short last row. */
export const expandableListPreviewFadedListClassName = `${expandableListItemsClassName} relative h-36 content-start`;

export const expandableListPreviewExpandedListClassName = `${expandableListItemsClassName} relative content-start`;

/**
 * From the fourth row to the bottom of the preview.
 * Three text-sm lines (1.25rem) and the gaps before that row (0.25rem) put its top at 4.5rem.
 */
export const expandableListPreviewFadeClassName =
  "pointer-events-none absolute inset-x-0 top-[4.5rem] bottom-0 z-40 bg-gradient-to-t from-white dark:from-background";

export const expandableListPreviewFades = (count: number): boolean =>
  count > expandableListPreviewSolidRowCount;

export const expandableListPreviewListClassNameFor = (count: number): string =>
  expandableListPreviewFades(count)
    ? expandableListPreviewFadedListClassName
    : expandableListPreviewListClassName;

export const expandableListMetaClassName = "text-right tabular-nums";

export const expandableListSectionLinkClassName =
  "justify-self-end px-1 text-right tabular-nums whitespace-nowrap text-muted-foreground text-sm hover:bg-muted";

export const expandableListItemClassName =
  "col-span-full grid min-w-0 grid-cols-subgrid";

export const expandableListItemExpandedClassName = "gap-y-1";

export const expandableListTriggerClassName =
  "col-span-full grid grid-cols-subgrid -mx-1 w-full items-center px-1 text-left hover:bg-muted";

export const expandableListTitleClassName = "min-w-0 truncate";

export const expandableListDetailsClassName = "col-span-full -mx-1 px-1";
