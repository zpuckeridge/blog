export interface Post {
  id: number;
  status: string;
  date_created: Date;
  date_updated: Date;
  title: string;
  slug: string;
  image: string;
  image_alt: string;
  description: string;
  tags: string[];
  content: string;
  signature: boolean;
  /** Missing or undefined when Directus has not added the field yet. */
  work_in_progress?: boolean;
}

export interface Note {
  id: number;
  status: string;
  date_created: Date;
  date_updated: Date;
  content: string;
  tags: string[];
}

export interface TimelineItem extends Omit<Post, "id"> {
  id: string;
  type: "Post" | "Note";
}

export interface Video {
  id: number;
  status: string;
  date_created: Date;
  date_updated: Date;
  title: string;
  slug: string;
  description: string;
  tags: string[];
  duration: number;
  playback_id: string;
}

export interface Book {
  id: number;
  status: string;
  date_created: Date;
  date_updated: Date;
  title: string;
  isbn: number;
  rating: number;
  image: string;
  published: Date;
  author: string;
}

export interface Movie {
  id: number;
  status: string;
  date_created: Date;
  date_updated: Date;
  title: string;
  rating: number;
  setting: string;
  image: string;
  with: string[];
}

export interface Event {
  id: number;
  status: string;
  date_created: Date;
  date_updated: Date;
  title: string;
  date: string;
  venue: string;
  /** Missing or undefined when not set in Directus. */
  city?: string;
  with?: { name: string }[] | string[];
  /** Missing or undefined when not set in Directus. */
  image?: string;
  /** Missing or undefined when not set in Directus. */
  url?: string;
  /** Missing or undefined when not set in Directus. */
  notes?: string;
}

export interface Credit {
  id: number;
  status: string;
  date_created: Date;
  date_updated: Date;
  title: string;
  release_date: Date;
  description: string;
  image: string;
  link: string;
  director: string;
  tags: string[];
}

export interface Project {
  id: number;
  status: string;
  date_created: Date;
  date_updated: Date;
  name: string;
  description: string;
  image: string;
  video: string;
  link: string;
  year_completed: number;
  tags: string[];
}

export type UseCategory =
  | "communication"
  | "office"
  | "programming"
  | "tools"
  | "vehicles"
  | "everyday_carry";

export interface UseItem {
  id: number;
  status: string;
  date_created: Date;
  date_updated: Date;
  category: UseCategory;
  /** Missing or undefined when Directus has not added the field yet. */
  category_sort?: number;
  /** Missing or undefined when Directus has not added the field yet. */
  sort?: number;
  title: string;
  description: string;
}
