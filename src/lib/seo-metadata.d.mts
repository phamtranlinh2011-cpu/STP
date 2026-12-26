import type { Metadata } from "next";

export declare const SEO_TITLE: string;
export declare const SEO_DESCRIPTION: string;
export declare const SEO_KEYWORDS: string[];
export declare function resolveSiteUrl(env?: Record<string, string | undefined>): string;
export declare function buildStructuredData(siteUrl?: string): Record<string, unknown>;
export declare function buildPageMetadata(input: {
  title?: string;
  description?: string;
  path?: string;
  noIndex?: boolean;
}): Metadata;

