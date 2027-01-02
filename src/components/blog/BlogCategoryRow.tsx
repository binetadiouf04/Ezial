import { ChevronRight } from 'lucide-react';
import SwipeRow from '@/components/SwipeRow';
import type { BlogCategory, BlogPostSummary } from '@/lib/supabaseBlog';
import BlogLink from './BlogLink';
import BlogSwipeCard from './BlogSwipeCard';
import { blogCategoryPath } from './blogShared';

// Une rubrique du blog sur une ligne à faire glisser, avec « Tout voir » vers sa page.
export default function BlogCategoryRow({ category, posts }: { category: BlogCategory; posts: BlogPostSummary[] }) {
  const titleId = `blog-rubrique-${category.slug}`;
  return (
    <section aria-labelledby={titleId} className="mt-10">
      <div className="mb-4 flex items-end justify-between gap-3">
        <h2 id={titleId} className="font-display text-2xl font-semibold text-ink">{category.name}</h2>
        <BlogLink href={blogCategoryPath(category.slug)} ariaLabel={`Tout voir : ${category.name}`} className="flex flex-shrink-0 items-center gap-1 whitespace-nowrap text-sm font-medium text-burgundy hover:underline">
          Tout voir <ChevronRight size={15} />
        </BlogLink>
      </div>
      <SwipeRow auto={false}>
        {posts.map((p) => <BlogSwipeCard key={p.id} post={p} showCategory={false} />)}
      </SwipeRow>
    </section>
  );
}
