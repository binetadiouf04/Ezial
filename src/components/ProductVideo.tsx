import { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, Maximize2, Play, RotateCcw, VideoOff } from 'lucide-react';

// Vidéo d'une fiche produit, pensée pour l'iPhone et les connexions mobiles
// (demande du 15 déc. 2026) :
// - la vidéo n'est PAS chargée avant la lecture : l'élément <video> n'a aucune
//   adresse (src) et preload="none" tant que la personne n'a pas touché « Lire la
//   vidéo » ; seule la miniature (image de couverture) est affichée ;
// - miniature : la couverture extraite à l'envoi par le vendeur (720 px,
//   product_images.thumbnail_storage_path, voir src/lib/videoOptimize.ts), sinon
//   la première photo du produit (anciennes vidéos sans couverture) ;
// - la vidéo lue est le fichier stocké (storage_path), c'est-à-dire la version
//   optimisée à l'envoi (MP4 H.264 720p, ~1,5 Mbit/s, index en tête) ;
// - toujours sans son (muted, et remise en muet si on tente de l'activer) ;
// - jamais de lecture automatique, jamais de boucle, et rien ne se passe à la fin
//   (pas de passage au média suivant) ; playsInline évite le plein écran forcé de
//   l'iPhone, mais un bouton « Plein écran » (demande du 18 déc. 2026) permet de
//   regarder la vidéo en grand (toujours sans son) ;
// - une seule vidéo lue à la fois ; mise en pause quand elle sort de l'écran ;
// - en quittant la fiche (ou en changeant de média), le téléchargement est
//   arrêté (src retiré) ;
// - indicateur de chargement pendant l'attente, et en cas d'échec un message
//   clair en français, avec « Réessayer » et le retour aux photos.

// Une seule vidéo en lecture à la fois sur la page.
let playingVideo: HTMLVideoElement | null = null;

type Phase = 'idle' | 'loading' | 'playing' | 'paused' | 'error';

export default function ProductVideo({
  src,
  poster,
  title,
  onShowPhotos,
}: {
  src: string;
  /** Miniature affichée avant la lecture : couverture de la vidéo, sinon première photo du produit. */
  poster?: string;
  /** Nom du produit, pour les lecteurs d'écran. */
  title: string;
  /** Retour à la première photo quand la vidéo ne peut pas être lue. */
  onShowPhotos?: () => void;
}) {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [phase, setPhase] = useState<Phase>('idle');
  const [attempt, setAttempt] = useState(0);
  const [posterFailed, setPosterFailed] = useState(false);
  const hasPoster = Boolean(poster) && !posterFailed;

  // Mise en pause dès que la vidéo sort de l'écran (jamais de reprise automatique).
  useEffect(() => {
    const el = wrapperRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) videoRef.current?.pause();
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // En quittant la fiche (ou en changeant de média, ou avant un nouvel essai) :
  // arrêt de la lecture ET du téléchargement en cours.
  useEffect(() => {
    const video = videoRef.current;
    return () => {
      if (!video) return;
      if (playingVideo === video) playingVideo = null;
      if (!video.getAttribute('src')) return;
      video.pause();
      video.removeAttribute('src');
      video.load();
    };
  }, [attempt]);

  // Lecture au toucher : l'adresse de la vidéo n'est donnée qu'ici, dans le
  // geste de la personne (rien n'est téléchargé avant).
  const play = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = true;
    video.defaultMuted = true;
    if (!video.getAttribute('src')) {
      video.preload = 'auto';
      video.src = src;
    }
    setPhase('loading');
    video.play().catch((err: unknown) => {
      // Une erreur de chargement arrive aussi par l'événement « error » ; une
      // interruption (AbortError) ne doit pas afficher d'erreur.
      if (!(err instanceof DOMException && err.name === 'AbortError')) setPhase((p) => (p === 'error' ? p : 'paused'));
    });
  }, [src]);

  // Plein écran : standard (Android, ordinateur, iPad) ou mode propre à l'iPhone.
  const fullscreen = () => {
    const video = videoRef.current as (HTMLVideoElement & { webkitEnterFullscreen?: () => void; webkitRequestFullscreen?: () => void }) | null;
    if (!video) return;
    try {
      if (video.requestFullscreen) void video.requestFullscreen().catch(() => video.webkitEnterFullscreen?.());
      else if (video.webkitEnterFullscreen) video.webkitEnterFullscreen();
      else video.webkitRequestFullscreen?.();
    } catch {
      video.webkitEnterFullscreen?.();
    }
  };

  const retry = () => {
    setPhase('idle');
    setAttempt((n) => n + 1);
  };

  const showPoster = phase === 'idle' || phase === 'error';

  return (
    <div ref={wrapperRef} className="relative h-full w-full bg-cream">
      {/* Sans miniature (ni couverture ni photo) : fond crème sobre, jamais de
         téléchargement de la vidéo pour en montrer une image. */}
      {!hasPoster && phase === 'idle' && (
        <div aria-hidden="true" className="absolute inset-0" style={{ background: 'repeating-linear-gradient(45deg, #EFE6DF 0 2px, #F8F3EE 2px 10px)' }} />
      )}
      <video
          key={attempt}
          ref={videoRef}
          // Aucune adresse ici : elle est donnée par play(), au toucher.
          poster={hasPoster ? poster : undefined}
          preload="none"
          muted
          playsInline
          disableRemotePlayback
          controls={phase === 'playing' || phase === 'paused'}
          controlsList="nodownload noremoteplayback"
          aria-label={`Vidéo du produit ${title} (sans son)`}
          className="relative h-full w-full object-cover [&:fullscreen]:object-contain [&:fullscreen]:bg-black"
          // Toujours sans son : si les commandes réactivent le son, la vidéo repasse en muet.
          onVolumeChange={(e) => { if (!e.currentTarget.muted) e.currentTarget.muted = true; }}
          // Fin de la vidéo : elle reste sur sa dernière image, rien ne défile.
          onEnded={() => setPhase('paused')}
          onWaiting={() => setPhase((p) => (p === 'playing' ? 'loading' : p))}
          onPlay={(e) => {
            if (playingVideo && playingVideo !== e.currentTarget) playingVideo.pause();
            playingVideo = e.currentTarget;
          }}
          onPlaying={() => setPhase('playing')}
          onPause={() => setPhase((p) => (p === 'error' ? p : 'paused'))}
          onLoadedMetadata={(e) => {
            // Piste vidéo illisible (codec non pris en charge par cet appareil,
            // ex. HEVC sur un Android) : certains navigateurs ne lèvent aucune
            // erreur et n'affichent qu'un cadre noir. Traité comme un échec.
            if (e.currentTarget.videoWidth === 0) setPhase('error');
          }}
          onError={(e) => { if (e.currentTarget.getAttribute('src')) setPhase('error'); }}
        />

      {/* Couverture tant que la vidéo n'a pas démarré (et en cas d'échec). */}
      {showPoster && hasPoster && (
        <img
          src={poster}
          alt=""
          aria-hidden="true"
          decoding="async"
          onError={() => setPosterFailed(true)}
          className="absolute inset-0 h-full w-full object-cover"
        />
      )}

      {phase === 'idle' && (
        <button
          type="button"
          onClick={play}
          className="absolute inset-0 flex flex-col items-center justify-center gap-2"
          aria-label={`Lire la vidéo du produit ${title} (sans son)`}
        >
          <span aria-hidden="true" className="flex h-16 w-16 items-center justify-center rounded-full bg-burgundy/90 text-cream shadow-lg ring-2 ring-cream/80">
            <Play size={26} fill="currentColor" className="translate-x-0.5" />
          </span>
          <span aria-hidden="true" className="rounded-full bg-white/90 px-3 py-1 text-xs font-semibold text-ink shadow">Lire la vidéo</span>
        </button>
      )}

      {(phase === 'playing' || phase === 'paused') && (
        <button
          type="button"
          onClick={fullscreen}
          aria-label="Voir la vidéo en plein écran"
          className="absolute right-2 top-2 flex h-9 w-9 items-center justify-center rounded-full bg-black/55 text-white shadow ring-1 ring-white/30"
        >
          <Maximize2 size={17} aria-hidden="true" />
        </button>
      )}

      {phase === 'loading' && (
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2" role="status">
          <span className="flex items-center gap-2 rounded-full bg-white/90 px-3.5 py-2 text-xs font-medium text-ink shadow">
            <Loader2 size={16} className="animate-spin" /> Chargement de la vidéo…
          </span>
        </div>
      )}

      {phase === 'error' && (
        <div className="absolute inset-0 flex items-center justify-center bg-ink/40 p-4" role="alert">
          <div className="max-w-[280px] rounded-xl bg-white p-4 text-center shadow-lg">
            <VideoOff size={22} className="mx-auto text-burgundy" />
            <p className="mt-2 text-sm font-medium text-ink">La vidéo ne peut pas être lue sur cet appareil ou la connexion est trop lente.</p>
            <div className="mt-3 flex justify-center gap-2">
              <button type="button" onClick={retry} className="inline-flex items-center gap-1.5 rounded-full border border-line px-3 py-1.5 text-xs font-semibold text-ink hover:bg-cream">
                <RotateCcw size={13} /> Réessayer
              </button>
              {onShowPhotos && (
                <button type="button" onClick={onShowPhotos} className="rounded-full bg-burgundy px-3 py-1.5 text-xs font-semibold text-cream hover:bg-burgundy-ruby">
                  Voir les photos
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
