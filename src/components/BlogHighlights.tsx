import { useEffect, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import SmartImage from '@/components/SmartImage';
import { fetchLatestBlogPosts, type BlogPostSummary } from '@/lib/supabaseBlog';
import SwipeRow from '@/components/SwipeRow';
import BlogLink from '@/components/blog/BlogLink';
import BlogSwipeCard from '@/components/blog/BlogSwipeCard';
import { BLOG_INDEX_PATH, blogPostPath } from '@/components/blog/blogShared';

// Un seul article publié : grande carte façon magazine, photo à gauche, titre et lien à droite.
function BlogWideCard({ post }: { post: BlogPostSummary }) {
  const href = blogPostPath(post.slug);
  return (
    <article className="group flex h-full overflow-hidden rounded-2xl bg-white card-shadow">
      <BlogLink href={href} tabIndex={-1} ariaHidden className="relative block w-[36%] flex-shrink-0 self-stretch overflow-hidden bg-white sm:w-[42%] lg:w-[46%]">
        <SmartImage
          src={post.coverImageUrl ?? ''}
          alt={post.coverImageAlt ?? ''}
          loading="lazy"
          className="absolute inset-0 h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
        />
      </BlogLink>
      <div className="flex min-w-0 flex-1 flex-col justify-center p-4 sm:p-8 lg:p-10">
        {post.category && <p className="eyebrow mb-1.5 !text-[10px]">{post.category.name}</p>}
        <h3 className="font-display text-lg font-semibold leading-snug text-ink sm:text-2xl lg:text-3xl">
          <BlogLink href={href} className="transition-colors hover:text-burgundy">{post.title}</BlogLink>
        </h3>
        {post.excerpt && <p className="mt-3 hidden text-sm leading-relaxed text-ink/60 sm:line-clamp-3">{post.excerpt}</p>}
        <BlogLink href={href} tabIndex={-1} ariaHidden className="mt-3 inline-flex items-center gap-1 text-sm font-medium text-burgundy sm:mt-5">
          Lire l’article <ChevronRight size={15} />
        </BlogLink>
      </div>
    </article>
  );
}

// « Conseils & tendances » : les derniers articles publiés, sur une bande de l'accueil (`className`). Dès 2 articles, une
// ligne à faire glisser du doigt, à l'horizontale (demande de la personne, 2 janv. 2027) : la page ne s'allonge pas.
// Rien n'est affiché pendant le chargement, sans article publié ou en cas d'erreur : jamais de bande vide.
const HOME_POSTS = 8;

export default function BlogHighlights({ className = '', fadeFrom }: { className?: string; fadeFrom?: string }) {
  const [posts, setPosts] = useState<BlogPostSummary[]>([]);

  useEffect(() => {
    let cancelled = false;
    fetchLatestBlogPosts(HOME_POSTS).then(({ posts: latest, failed }) => {
      if (!cancelled && !failed) setPosts(latest);
    }).catch(() => { /* nothing shown */ });
    return () => { cancelled = true; };
  }, []);

  if (posts.length === 0) return null;

  return (
    <section aria-labelledby="blog-highlights-title" className={className}>
      <div className="mb-5 flex items-end justify-between gap-3">
        <div>
          <p className="eyebrow mb-1.5">Le blog Ezial</p>
          <h2 id="blog-highlights-title" className="section-title">Conseils & tendances</h2>
        </div>
        <BlogLink href={BLOG_INDEX_PATH} className="flex flex-shrink-0 items-center gap-1 whitespace-nowrap text-sm font-medium text-burgundy hover:underline">
          Voir tout <ChevronRight size={15} />
        </BlogLink>
      </div>
      {posts.length === 1 ? (
        <div className="mx-auto max-w-5xl"><BlogWideCard post={posts[0]} /></div>
      ) : (
        <SwipeRow fadeFrom={fadeFrom} auto={false}>
          {posts.map((p) => <BlogSwipeCard key={p.id} post={p} />)}
        </SwipeRow>
      )}
    </section>
  );
}
