"use client";

import { Analytics } from "@vercel/analytics/next";

const publicRoutes = [
  "/features",
  "/pricing",
  "/contact",
  "/demo",
  "/about",
  "/security",
  "/blog",
  "/cookies",
  "/privacy",
  "/terms",
  "/network",
];

export default function PublicAnalytics() {
  return (
    <Analytics
      beforeSend={(event) => {
        const url = new URL(event.url, window.location.origin);

        const allowed =
          url.pathname === "/" ||
          publicRoutes.some(
            (route) =>
              url.pathname === route ||
              url.pathname.startsWith(route + "/")
          );

        if (!allowed) return null;

        url.search = "";
        url.hash = "";

        return { ...event, url: url.toString() };
      }}
    />
  );
}
