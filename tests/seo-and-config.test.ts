import { afterEach, describe, expect, it, vi } from "vitest";
import nextConfig from "../next.config";
import robots from "@/app/robots";
import sitemap from "@/app/sitemap";
import {
  buildGuestEventMetadata,
  buildHallMetadata,
  buildHomeMetadata,
  buildPrivacyMetadata,
  buildRootMetadata,
} from "@/lib/seo-metadata";
import { buildSiteUrl, getSiteOrigin } from "@/lib/site-url";

describe("Stage 4: standalone config, 301 redirects without chains, canonical & SEO metadata", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("enables standalone output, disables trailing slash, and uses strict HTTP 301 redirects without chains or loops", async () => {
    expect(nextConfig.output).toBe("standalone");
    expect(nextConfig.trailingSlash).toBe(false);

    const rules = await nextConfig.redirects!();
    expect(rules.length).toBeGreaterThanOrEqual(6);

    const sources = new Set(rules.map((r) => r.source));

    for (const rule of rules) {
      expect("statusCode" in rule ? rule.statusCode : undefined).toBe(301);
      expect("permanent" in rule ? rule.permanent : undefined).toBeUndefined();
      // No redirect destination may point to another redirect source (zero chains/loops)
      expect(sources.has(rule.destination)).toBe(false);
      // No hash fragments in HTTP Location headers
      expect(rule.destination.includes("#")).toBe(false);
    }

    expect(sources.has("/index.html")).toBe(true);
    expect(sources.has("/index.php")).toBe(true);
    expect(sources.has("/mail.php")).toBe(true);
    expect(sources.has("/privacy-policy.html")).toBe(true);
    expect(sources.has("/hall-rental.html")).toBe(true);
    expect(sources.has("/spasibo.html")).toBe(true);
  });

  it("resolves NEXT_PUBLIC_SITE_URL cleanly in site-url, robots.txt, and sitemap.xml", () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://stage.example.com/");
    expect(getSiteOrigin()).toBe("https://stage.example.com");
    expect(buildSiteUrl("/")).toBe("https://stage.example.com");
    expect(buildSiteUrl("/privacy/")).toBe(
      "https://stage.example.com/privacy"
    );

    const robotsCfg = robots();
    expect(robotsCfg.host).toBe("https://stage.example.com");
    expect(robotsCfg.sitemap).toBe(
      "https://stage.example.com/sitemap.xml"
    );

    const entries = sitemap();
    const urls = entries.map((e) => e.url);
    expect(urls).toContain("https://stage.example.com");
    expect(urls).toContain(
      "https://stage.example.com/halls/alpha"
    );
    expect(urls).toContain("https://stage.example.com/halls/beta");
    expect(urls).toContain("https://stage.example.com/halls/maly");
    expect(urls).toContain("https://stage.example.com/privacy");

    // Malformed NEXT_PUBLIC_SITE_URL safely falls back to production domain
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "not-a-valid-url");
    expect(getSiteOrigin()).toBe("https://example.com");
  });

  it("sets canonical tags, preserves full OpenGraph fields on /halls/[slug] & /privacy, and enforces noindex on /event/[slug]", () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://example.com");

    const rootMeta = buildRootMetadata();
    expect(rootMeta.metadataBase?.toString()).toBe(
      "https://example.com/"
    );
    expect(buildHomeMetadata().alternates?.canonical).toBe("/");

    const hallMeta = buildHallMetadata("alpha");
    expect(hallMeta.alternates?.canonical).toBe("/halls/alpha");
    expect(hallMeta.openGraph).toMatchObject({
      url: "https://example.com/halls/alpha",
      siteName: "Площадка",
      locale: "ru_RU",
      type: "website",
    });

    const privacyMeta = buildPrivacyMetadata();
    expect(privacyMeta.alternates?.canonical).toBe("/privacy");
    expect(privacyMeta.description).toMatch(/152-ФЗ/);
    expect(privacyMeta.openGraph).toMatchObject({
      url: "https://example.com/privacy",
      siteName: "Площадка",
      locale: "ru_RU",
    });

    expect(buildGuestEventMetadata(null).robots).toEqual({
      index: false,
      follow: false,
    });
    expect(
      buildGuestEventMetadata({
        slug: "ev-private",
        bookingId: "BKG-12345678",
        title: "Совет директоров",
        hallId: "alpha",
        eventDate: "2026-12-30",
        startTime: "09:00",
        endTime: "14:00",
        organizerNote: null,
        createdAt: "2026-12-22T10:00:00.000Z",
      }).robots
    ).toEqual({ index: false, follow: false });
  });
});
