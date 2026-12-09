/**
 * Blog layout: keeps /blog out of search results until there are real posts.
 * The two MDX files in content/blog are the starter template's examples; they
 * stay so the static export of /blog/[slug] still has params to build. When
 * you publish your own posts, delete them and drop this `robots` override
 * (and re-add the blog URLs in src/app/sitemap.ts).
 */
import type { Metadata } from 'next';
import type { ReactNode } from 'react';

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export default function BlogLayout({ children }: { children: ReactNode }) {
  return children;
}
