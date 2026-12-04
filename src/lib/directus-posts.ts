import { readItems } from "@directus/sdk";

import type { Post } from "@/interfaces/content-item";
import { withContentCache } from "@/lib/directus-content-cache";
import { isUnknownWorkInProgressFieldError } from "@/lib/directus-sdk-errors";
import { isRemovedTimelinePostSlug } from "@/lib/removed-timeline";

import { getDirectus } from "./directus";

const POST_FIELDS = [
  "id",
  "status",
  "date_created",
  "date_updated",
  "title",
  "slug",
  "image",
  "image_alt",
  "description",
  "tags",
  "content",
  "signature",
  "work_in_progress",
] as const;

const requestPublishedPosts = async <T extends readonly string[]>(query: {
  fields: T;
  filter: {
    slug?: { _eq: string };
    status: { _eq: "published" };
  };
  limit?: number;
}): Promise<Post[]> => {
  const fields = query.fields as readonly (typeof POST_FIELDS)[number][];
  const usesWipField = fields.includes("work_in_progress");

  try {
    return (await getDirectus().request(
      readItems("posts", {
        fields: [...query.fields],
        filter: query.filter,
        limit: query.limit,
      })
    )) as Post[];
  } catch (error) {
    if (!usesWipField || !isUnknownWorkInProgressFieldError(error)) {
      throw error;
    }

    const fieldsWithoutWip = fields.filter(
      (field) => field !== "work_in_progress"
    );

    return (await getDirectus().request(
      readItems("posts", {
        fields: fieldsWithoutWip,
        filter: query.filter,
        limit: query.limit,
      })
    )) as Post[];
  }
};

const HOMEPAGE_POST_FIELDS = [
  "title",
  "slug",
  "date_created",
  "status",
] as const;

export type HomepagePostPreview = Pick<
  Post,
  (typeof HOMEPAGE_POST_FIELDS)[number]
>;

export const getHomepagePosts = (): Promise<HomepagePostPreview[]> =>
  withContentCache("posts:homepage-preview", async () => {
    try {
      return await requestPublishedPosts({
        fields: [...HOMEPAGE_POST_FIELDS],
        filter: {
          status: {
            _eq: "published",
          },
        },
      });
    } catch (error) {
      console.error("Error fetching homepage posts:", error);
      return [];
    }
  });

export const getPosts = (): Promise<Post[]> =>
  withContentCache("posts", async () => {
    try {
      return await requestPublishedPosts({
        fields: [...POST_FIELDS],
        filter: {
          status: {
            _eq: "published",
          },
        },
      });
    } catch (error) {
      console.error("Error fetching posts:", error);
      return [];
    }
  });

export const getPostBySlug = (slug: string): Promise<Post | null> =>
  withContentCache(`post:${slug}`, async () => {
    if (isRemovedTimelinePostSlug(slug)) {
      return null;
    }

    try {
      const posts = await requestPublishedPosts({
        fields: [...POST_FIELDS],
        filter: {
          slug: {
            _eq: slug,
          },
          status: {
            _eq: "published",
          },
        },
        limit: 1,
      });

      return posts.length > 0 ? (posts[0] as Post) : null;
    } catch {
      return null;
    }
  });
