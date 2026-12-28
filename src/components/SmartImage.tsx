import { useState } from 'react';

export default function SmartImage({
  src,
  alt,
  className,
  loading = 'lazy',
  fetchPriority,
  fallbackSrc = `${import.meta.env.BASE_URL}ezial-fallback.webp`,
  width,
  height,
}: {
  src: string;
  alt: string;
  className?: string;
  loading?: 'lazy' | 'eager';
  /** Pass 'high' for an image already visible on load (e.g. a product's
   * main photo) — 'lazy' loading on that same image tells the browser to
   * defer starting the fetch until it can confirm visibility, which delays
   * the page's largest visible image instead of prioritizing it. */
  fetchPriority?: 'high' | 'low' | 'auto';
  fallbackSrc?: string;
  /** Dimensions réelles du fichier (ex. 960×1200 pour une photo produit, 240×300
   * pour sa miniature) : le navigateur connaît la proportion avant le
   * téléchargement, la mise en page ne bouge pas quand l'image arrive. Le
   * rendu à l'écran reste fixé par className. */
  width?: number;
  height?: number;
}) {
  // L'échec est retenu POUR CETTE ADRESSE, pas pour toujours : la copie locale du catalogue peut contenir une photo
  // remplacée depuis ; quand la bonne adresse arrive, elle doit s'afficher (audit du 28 déc. 2026).
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null);
  const errored = failedSrc !== null && failedSrc === src;
  const loaded = loadedSrc === src;
  // Two failure modes `onError` alone misses: an empty/falsy `src` (some
  // browsers never fire `error` for `<img src="">` — it just renders
  // nothing, the exact "big empty rectangle" symptom) and a corrupted or
  // zero-byte file that "loads" (no network error) but decodes to 0×0 — a
  // truncated upload, for instance. Both are treated as real failures here
  // so the fallback only ever replaces a genuinely unavailable image, never
  // a slow-but-working one.
  const showFallback = errored || !src;
  // A subtle pulse while the real image is still in flight — a slow
  // connection (the iPad/Wi-Fi case already diagnosed elsewhere) otherwise
  // reads as "broken" for however long the request takes, even though
  // nothing is actually wrong. Never applied to the fallback itself (a
  // small local asset, effectively instant).
  const pulseClass = !loaded && !showFallback ? ' bg-ink/5 animate-pulse' : '';
  return (
    <img
      src={showFallback ? fallbackSrc : src}
      alt={alt}
      width={width}
      height={height}
      loading={loading}
      decoding="async"
      // React 18.3 doesn't special-case fetchPriority yet (unlike React 19),
      // so passing it as a JSX prop warns about an unrecognized DOM
      // attribute. The lowercase HTML attribute name sidesteps that.
      {...(fetchPriority ? { fetchpriority: fetchPriority } : {})}
      onError={() => setFailedSrc(src)}
      onLoad={(e) => { if (e.currentTarget.naturalWidth === 0) setFailedSrc(src); else setLoadedSrc(src); }}
      className={`${className ?? ''}${pulseClass}`}
    />
  );
}
