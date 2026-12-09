import AboutCollectionPage from "@/components/about-collection-page";
import EventsAll from "@/components/events-all";
import type { Event } from "@/interfaces/content-item";

const EventsPage = ({ events }: { events: Event[] }) => (
  <AboutCollectionPage>
    <EventsAll events={events} />
  </AboutCollectionPage>
);

export default EventsPage;
