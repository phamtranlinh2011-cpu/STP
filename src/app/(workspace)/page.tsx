import type { Metadata } from "next";
import { buildPageMetadata, SEO_DESCRIPTION } from "@/lib/seo-metadata.mjs";
import HomeClient from "./home-client";

export const metadata: Metadata = buildPageMetadata({
  description: SEO_DESCRIPTION,
  path: "/",
});

export default function HomePage() {
  return <HomeClient />;
}
