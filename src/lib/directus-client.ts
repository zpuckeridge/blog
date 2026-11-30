import { createDirectus, rest, staticToken } from "@directus/sdk";

import { getDirectusUrl } from "@/lib/directus-config";

/**
 * A missing or blank token is left off the client. Directus then answers
 * `403` for `posts`, which is the same response as the public role.
 */
export const directusClientFor = (token: string | undefined) => {
  const base = createDirectus(getDirectusUrl()).with(rest());
  const trimmed = token?.trim();
  if (!trimmed) {
    return base;
  }

  return base.with(staticToken(trimmed));
};
