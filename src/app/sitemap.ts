/**
 * Static sitemap — generated at build time. Lists the home page only.
 *
 * The blog is hidden for now (content/blog holds only the starter template's
 * example posts; see src/app/blog/layout.tsx). When you publish real posts,
 * add `${base}/blog/` and the posts from getAllPosts() (src/lib/blog.ts) back.
 *
 * Note: with `output: 'export'` + `trailingSlash: true`, Next emits this as
 * out/sitemap.xml. URLs use SITE_URL from content/site.ts.
 */
import type { MetadataRoute } from 'next';
import { SITE_URL } from '@content/site';

export const dynamic = 'force-static';

export default function sitemap(): MetadataRoute.Sitemap {
  const base = SITE_URL.replace(/\/$/, '');
  return [{ url: `${base}/`, changeFrequency: 'monthly', priority: 1 }];
}
