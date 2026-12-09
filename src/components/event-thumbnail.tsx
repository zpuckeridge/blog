import SiteImage from "@/components/site-image";
import { ImageZoom } from "@/components/zoom-image";
import { directusAssetUrl, directusAssetZoomUrl } from "@/lib/directus-asset";

interface EventThumbnailProps {
  alt: string;
  assetId: string;
}

/** Square thumb with centre crop — works for landscape and square event art. */
const EventThumbnail = ({ alt, assetId }: EventThumbnailProps) => (
  <div className="relative size-10 min-w-10 shrink-0 overflow-hidden">
    <ImageZoom className="size-full">
      <SiteImage
        alt={alt}
        className="size-full object-cover shadow"
        height={80}
        src={directusAssetUrl(assetId, {
          fit: "cover",
          height: 80,
          width: 80,
        })}
        width={80}
        zoomSrc={directusAssetZoomUrl(assetId)}
      />
    </ImageZoom>
  </div>
);

export default EventThumbnail;
