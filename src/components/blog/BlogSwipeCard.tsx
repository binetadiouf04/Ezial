import { ChevronRight } from 'lucide-react';
import SmartImage from '@/components/SmartImage';
import type { BlogPostSummary } from '@/lib/supabaseBlog';
import BlogLink from './BlogLink';
import { blogPostPath } from './blogShared';

// Carte d'article pour une ligne à faire glisser (accueil et page du blog) : photo en haut, titre et lien en dessous.
// La carte suivante dépasse toujours un peu, pour montrer qu'il y en a d'autres.
export default function BlogSwipeCard({ post, showCategory = true }: { post: BlogPostSummary; showCategory?: boolean }) {
  const href = blogPostPath(post.slug);
  return (
    <article className="group flex w-[72vw] max-w-[290px] flex-shrink-0 lg:w-[calc((100%-3rem)/3.25)] lg:max-w-none snap-start flex-col overflow-hidden rounded-2xl border border-line bg-white">
      <BlogLink href={href} tabIndex={-1} ariaHidden className="block aspect-[16/10] overflow-hidden bg-cream">
        <SmartImage
          src={post.coverImageUrl ?? ''}
          alt={post.coverImageAlt ?? ''}
          loading="lazy"
          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
        />
      </BlogLink>
      <div className="flex flex-1 flex-col p-4">
        {showCategory && post.category && <p className="eyebrow mb-1.5 !text-[10px]">{post.category.name}</p>}
        <h3 className="font-display text-lg font-semibold leading-snug text-ink">
          <BlogLink href={href} className="transition-colors hover:text-burgundy">{post.title}</BlogLink>
        </h3>
        <BlogLink href={href} tabIndex={-1} ariaHidden className="mt-auto inline-flex items-center gap-1 pt-3 text-sm font-medium text-burgundy">
          Lire l’article <ChevronRight size={15} />
        </BlogLink>
      </div>
    </article>
  );
}
