export const DEFAULT_SITE_ORIGIN = "https://example.com";

/**
 * Возвращает канонический origin сайта без завершающего слэша из NEXT_PUBLIC_SITE_URL
 * (с безопасным откатом на https://example.com).
 */
export function getSiteOrigin(): string {
  const raw = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (!raw) return DEFAULT_SITE_ORIGIN;

  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return DEFAULT_SITE_ORIGIN;
    }
    return parsed.origin;
  } catch {
    return DEFAULT_SITE_ORIGIN;
  }
}

export function buildSiteUrl(pathname: string = "/"): string {
  const origin = getSiteOrigin();
  if (!pathname || pathname === "/") {
    return origin;
  }
  const cleanPath = pathname.startsWith("/") ? pathname : `/${pathname}`;
  return `${origin}${cleanPath.replace(/\/+$/, "")}`;
}
