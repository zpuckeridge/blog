import WatchedPreview from "@/components/watched-preview";
import type { Movie } from "@/interfaces/content-item";

const ShowsPreview = ({ shows }: { shows: Movie[] }) => (
  <WatchedPreview href="/about/shows" items={shows} label="Shows" />
);

export default ShowsPreview;
