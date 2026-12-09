import ArticlesPreview from "@/components/articles-preview";
import BooksPreview from "@/components/books-preview";
import CreditsPreview from "@/components/credits-preview";
import EventsPreview from "@/components/events-preview";
import MoviesPreview from "@/components/movies-preview";
import type { Book, Credit, Event, Movie } from "@/interfaces/content-item";
import type { ReadArticle } from "@/lib/read-articles";

interface ActivityListsProps {
  articles: readonly ReadArticle[];
  books: Book[];
  credits: Credit[];
  events: Event[];
  movies: Movie[];
}

const ActivityLists = ({
  articles,
  books,
  credits,
  events,
  movies,
}: ActivityListsProps) => (
  <div className="flex flex-col gap-10">
    <ArticlesPreview articles={articles} />
    <BooksPreview books={books} />
    <MoviesPreview movies={movies} />
    <EventsPreview events={events} />
    <CreditsPreview credits={credits} />
  </div>
);

export default ActivityLists;
