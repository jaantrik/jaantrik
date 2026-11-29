import type { MetadataRoute } from "next";
import { GAME_URL } from "./site.ts";

export const dynamic = "force-static";

// Public, indexable pages only: the host and play screens stay out of search results.
export default function sitemap(): MetadataRoute.Sitemap {
  return ["", "how-to-play/", "privacy/"].map((path) => ({ url: `${GAME_URL}${path}` }));
}
