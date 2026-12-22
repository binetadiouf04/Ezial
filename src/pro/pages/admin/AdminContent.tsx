import { useState } from 'react';
import AdminBlog from './AdminBlog';
import AdminCollections from './AdminCollections';
import AdminHeroBanners from './AdminHeroBanners';

// Hero and "À découvrir" management removed from the Admin per explicit
// request — those sections are now only ever changed through development.
// « Contenu » = collections d'événements (Korité, Tabaski…) et bannières de l'accueil (une photo par format), ajoutées
// le 22 déc. 2026 à la demande de la personne, puis le blog.
export default function AdminContent() {
  const [tab, setTab] = useState<'collections' | 'bannieres' | 'blog'>('collections');
  const tabClass = (t: string) => `rounded-full px-4 py-1.5 text-sm font-medium transition-colors ${tab === t ? 'bg-burgundy text-white' : 'text-ink/60'}`;
  return (
    <div className="space-y-5">
      <div className="inline-flex rounded-full border border-line bg-white p-1">
        <button onClick={() => setTab('collections')} className={tabClass('collections')}>Collections</button>
        <button onClick={() => setTab('bannieres')} className={tabClass('bannieres')}>Bannières</button>
        <button onClick={() => setTab('blog')} className={tabClass('blog')}>Blog</button>
      </div>
      {tab === 'collections' ? <AdminCollections /> : tab === 'bannieres' ? <AdminHeroBanners /> : <AdminBlog />}
    </div>
  );
}
