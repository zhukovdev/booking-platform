import type { MetadataRoute } from "next";
import { HALLS } from "@/data/halls";
import { buildSiteUrl, getSiteOrigin } from "@/lib/site-url";

const SITE_CONTENT_LAST_MODIFIED = new Date("2026-12-22T00:00:00.000Z");

export default function sitemap(): MetadataRoute.Sitemap {
  const baseUrl = getSiteOrigin();

  const hallEntries: MetadataRoute.Sitemap = HALLS.map((hall) => ({
    url: buildSiteUrl(`/halls/${hall.id}`),
    lastModified: SITE_CONTENT_LAST_MODIFIED,
    changeFrequency: "weekly",
    priority: 0.9,
  }));

  return [
    {
      url: baseUrl,
      lastModified: SITE_CONTENT_LAST_MODIFIED,
      changeFrequency: "weekly",
      priority: 1.0,
    },
    ...hallEntries,
    {
      url: buildSiteUrl("/privacy"),
      lastModified: SITE_CONTENT_LAST_MODIFIED,
      changeFrequency: "yearly",
      priority: 0.3,
    },
  ];
}
