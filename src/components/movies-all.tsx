import WatchedAll from "@/components/watched-all";
import type { Movie } from "@/interfaces/content-item";

const MoviesAll = ({ movies }: { movies: Movie[] }) => (
  <WatchedAll items={movies} title="Movies" />
);

export default MoviesAll;
