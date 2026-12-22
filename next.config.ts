import type { NextConfig } from "next";

const SECURITY_HEADERS = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=()",
  },
  {
    key: "Strict-Transport-Security",
    value: "max-age=63072000; includeSubDomains; preload",
  },
];

const nextConfig: NextConfig = {
  output: "standalone",
  trailingSlash: false,
  poweredByHeader: false,
  images: {
    formats: ["image/avif", "image/webp"],
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: SECURITY_HEADERS,
      },
    ];
  },
  async redirects() {
    return [
      {
        source: "/index.html",
        destination: "/",
        statusCode: 301,
      },
      {
        source: "/index.php",
        destination: "/",
        statusCode: 301,
      },
      {
        source: "/mail.php",
        destination: "/",
        statusCode: 301,
      },
      {
        source: "/privacy-policy.html",
        destination: "/privacy",
        statusCode: 301,
      },
      {
        source: "/hall-rental.html",
        destination: "/",
        statusCode: 301,
      },
      {
        source: "/spasibo.html",
        destination: "/",
        statusCode: 301,
      },
    ];
  },
};

export default nextConfig;
