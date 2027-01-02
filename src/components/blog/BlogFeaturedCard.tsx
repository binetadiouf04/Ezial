import { ChevronRight } from 'lucide-react';
import SmartImage from '@/components/SmartImage';
import type { BlogPostSummary } from '@/lib/supabaseBlog';
import BlogLink from './BlogLink';
import { blogPostPath, formatBlogDate } from './blogShared';

// Dernier article, en haut de la page du blog : photo au-dessus du texte sur téléphone, photo à gauche et texte à droite
// sur iPad et ordinateur, pour occuper toute la largeur sans vide (demande de la personne, 2 janv. 2027).
export default function BlogFeaturedCard({ post }: { post: BlogPostSummary }) {
  const href = blogPostPath(post.slug);
  return (
    <article className="group flex flex-col overflow-hidden rounded-2xl border border-line bg-white md:flex-row">
      <BlogLink href={href} tabIndex={-1} ariaHidden className="block aspect-[16/9] overflow-hidden bg-cream md:aspect-[4/3] md:w-1/2 md:flex-shrink-0 lg:aspect-[16/10]">
        <SmartImage
          src={post.coverImageUrl ?? ''}
          alt={post.coverImageAlt ?? ''}
          loading="eager"
          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
        />
      </BlogLink>
      <div className="flex flex-1 flex-col justify-center p-5 md:p-7 lg:p-12">
        {post.category && <p className="eyebrow mb-2">{post.category.name}</p>}
        <h2 className="font-display text-xl font-semibold leading-snug text-ink md:text-2xl lg:text-4xl lg:leading-tight">
          <BlogLink href={href} className="transition-colors hover:text-burgundy">{post.title}</BlogLink>
        </h2>
        {post.excerpt && <p className="mt-3 line-clamp-3 text-sm leading-relaxed text-ink/60 lg:line-clamp-4 lg:text-base">{post.excerpt}</p>}
        <p className="mt-3 text-xs text-ink/45"><time dateTime={post.publishedAt}>{formatBlogDate(post.publishedAt)}</time></p>
        <BlogLink href={href} tabIndex={-1} ariaHidden className="mt-4 inline-flex items-center gap-1 text-sm font-medium text-burgundy">
          Lire l’article <ChevronRight size={15} />
        </BlogLink>
      </div>
    </article>
  );
}
