import WatchedAll from "@/components/watched-all";
import type { Movie } from "@/interfaces/content-item";

const ShowsAll = ({ shows }: { shows: Movie[] }) => (
  <WatchedAll items={shows} title="Shows" />
);

export default ShowsAll;
