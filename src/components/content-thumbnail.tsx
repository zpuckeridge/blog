import SiteImage from "@/components/site-image";
import { ImageZoom } from "@/components/zoom-image";
import { directusAssetUrl, directusAssetZoomUrl } from "@/lib/directus-asset";

interface ContentThumbnailProps {
  alt: string;
  assetId: string;
}

/** Same height as the two-line detail chips. Width follows the picture. */
const ContentThumbnail = ({ alt, assetId }: ContentThumbnailProps) => (
  <div className="inline-block h-12 shrink-0">
    <ImageZoom className="h-full w-auto" intrinsic>
      <SiteImage
        alt={alt}
        className="block h-full w-auto shadow"
        height={96}
        src={directusAssetUrl(assetId, { height: 96 })}
        zoomSrc={directusAssetZoomUrl(assetId)}
      />
    </ImageZoom>
  </div>
);

export default ContentThumbnail;
