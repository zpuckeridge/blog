import SiteImage from "@/components/site-image";
import { ImageZoom } from "@/components/zoom-image";
import { directusAssetUrl, directusAssetZoomUrl } from "@/lib/directus-asset";

interface EventThumbnailProps {
  alt: string;
  assetId: string;
}

/** Square thumb, the same height as the two-line detail chips beside it. */
const EventThumbnail = ({ alt, assetId }: EventThumbnailProps) => (
  <div className="relative h-12 w-12 min-w-12 shrink-0 overflow-hidden">
    <ImageZoom className="size-full">
      <SiteImage
        alt={alt}
        className="size-full object-cover shadow"
        height={96}
        src={directusAssetUrl(assetId, {
          fit: "cover",
          height: 96,
          width: 96,
        })}
        width={96}
        zoomSrc={directusAssetZoomUrl(assetId)}
      />
    </ImageZoom>
  </div>
);

export default EventThumbnail;
