import { useEffect, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import SmartImage from '@/components/SmartImage';
import { fetchLatestBlogPosts, type BlogPostSummary } from '@/lib/supabaseBlog';
import BlogLink from '@/components/blog/BlogLink';
import { BLOG_INDEX_PATH, blogPostPath } from '@/components/blog/blogShared';

// Carte d'article compacte de l'accueil, façon magazine : photo à gauche, titre et lien à droite.
function BlogRowCard({ post, wide }: { post: BlogPostSummary; wide: boolean }) {
  const href = blogPostPath(post.slug);
  return (
    <article className="group flex h-full overflow-hidden rounded-2xl bg-white card-shadow">
      <BlogLink href={href} tabIndex={-1} ariaHidden className={`relative block w-[36%] flex-shrink-0 self-stretch overflow-hidden bg-white ${wide ? 'sm:w-[42%] lg:w-[46%]' : ''}`}>
        <SmartImage
          src={post.coverImageUrl ?? ''}
          alt={post.coverImageAlt ?? ''}
          loading="lazy"
          className="absolute inset-0 h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
        />
      </BlogLink>
      <div className={`flex min-w-0 flex-1 flex-col justify-center p-4 ${wide ? 'sm:p-8 lg:p-10' : ''}`}>
        {post.category && <p className="eyebrow mb-1.5 !text-[10px]">{post.category.name}</p>}
        <h3 className={`font-display text-lg font-semibold leading-snug text-ink ${wide ? 'sm:text-2xl lg:text-3xl' : ''}`}>
          <BlogLink href={href} className="transition-colors hover:text-burgundy">{post.title}</BlogLink>
        </h3>
        {wide && post.excerpt && <p className="mt-3 hidden text-sm leading-relaxed text-ink/60 sm:line-clamp-3">{post.excerpt}</p>}
        <BlogLink href={href} tabIndex={-1} ariaHidden className={`mt-3 inline-flex items-center gap-1 text-sm font-medium text-burgundy ${wide ? 'sm:mt-5' : ''}`}>
          Lire l’article <ChevronRight size={15} />
        </BlogLink>
      </div>
    </article>
  );
}

// « Conseils & tendances » : les 3 derniers articles publiés, sur une bande de l'accueil (`className`). Rien n'est
// affiché pendant le chargement, sans article publié ou en cas d'erreur : jamais de bande vide.
export default function BlogHighlights({ className = '' }: { className?: string }) {
  const [posts, setPosts] = useState<BlogPostSummary[]>([]);

  useEffect(() => {
    let cancelled = false;
    fetchLatestBlogPosts(3).then(({ posts: latest, failed }) => {
      if (!cancelled && !failed) setPosts(latest);
    }).catch(() => { /* nothing shown */ });
    return () => { cancelled = true; };
  }, []);

  if (posts.length === 0) return null;
  const single = posts.length === 1;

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
      <div className={single ? 'mx-auto max-w-5xl' : `grid grid-cols-1 gap-3 sm:gap-5 ${posts.length === 2 ? 'md:grid-cols-2' : 'md:grid-cols-2 lg:grid-cols-3'}`}>
        {posts.map((p) => <BlogRowCard key={p.id} post={p} wide={single} />)}
      </div>
    </section>
  );
}
