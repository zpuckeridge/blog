import AboutCollectionPage from "@/components/about-collection-page";
import ShowsAll from "@/components/shows-all";
import type { Movie } from "@/interfaces/content-item";

const ShowsPage = ({ shows }: { shows: Movie[] }) => (
  <AboutCollectionPage>
    <ShowsAll shows={shows} />
  </AboutCollectionPage>
);

export default ShowsPage;
