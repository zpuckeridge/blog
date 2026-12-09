import WatchedPreview from "@/components/watched-preview";
import type { Movie } from "@/interfaces/content-item";

const MoviesPreview = ({ movies }: { movies: Movie[] }) => (
  <WatchedPreview href="/about/movies" items={movies} label="Movies" />
);

export default MoviesPreview;
