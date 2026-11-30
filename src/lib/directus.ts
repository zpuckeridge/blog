import { directusClientFor } from "@/lib/directus-client";
import { getDirectusToken } from "@/lib/directus-token";

/**
 * Read the token when a request runs. Capturing it while this module first
 * loads can see an empty Worker secret, and later requests then go out with
 * no token.
 */
let warnedMissingToken = false;

export const getDirectus = () => {
  const token = getDirectusToken();
  if (!token?.trim() && !warnedMissingToken) {
    warnedMissingToken = true;
    console.warn(
      "DIRECTUS_TOKEN is not set; Directus requests are unauthenticated."
    );
  }

  return directusClientFor(token);
};
