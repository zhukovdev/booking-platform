import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  images: {
    formats: ["image/avif", "image/webp"],
  },
  async redirects() {
    return [
      {
        source: "/index.html",
        destination: "/",
        permanent: true,
      },
      {
        source: "/privacy-policy.html",
        destination: "/privacy",
        permanent: true,
      },
      {
        source: "/hall-rental.html",
        destination: "/",
        permanent: true,
      },
      {
        source: "/spasibo.html",
        destination: "/#calculator",
        permanent: true,
      },
    ];
  },
};

export default nextConfig;
