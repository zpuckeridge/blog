import ContentThumbnail from "@/components/content-thumbnail";
import type { Movie } from "@/interfaces/content-item";
import { formatDirectusRelationList } from "@/lib/directus-relations";

const WatchedTitleDetails = ({ item }: { item: Movie }) => (
  <>
    {item.image ? (
      <ContentThumbnail alt={item.title.trim()} assetId={item.image} />
    ) : null}
    <div className="min-w-20 bg-neutral-100 px-3 py-1 dark:bg-neutral-900">
      <p className="text-sm text-muted-foreground">Rating</p>
      <p className="text-sm">{item.rating}/10</p>
    </div>

    {item.setting ? (
      <div className="min-w-20 bg-neutral-100 px-3 py-1 dark:bg-neutral-900">
        <p className="text-sm text-muted-foreground">Setting</p>
        <p className="text-sm">{item.setting}</p>
      </div>
    ) : null}

    {item.with ? (
      <div className="min-w-20 bg-neutral-100 px-3 py-1 dark:bg-neutral-900">
        <p className="text-sm text-muted-foreground">With</p>
        <p className="text-sm">{formatDirectusRelationList(item.with)}</p>
      </div>
    ) : null}
  </>
);

export default WatchedTitleDetails;
