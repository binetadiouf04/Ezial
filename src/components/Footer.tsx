import { openConsentChoices } from '@/lib/tracking';
import { useState, type MouseEvent, type ReactNode } from 'react';
import { useApp } from '@/store/AppContext';
// Moyens de paiement : Wave, Orange Money et les cartes acceptées par Bictorys (Visa, Mastercard).
const PAYMENT_LOGOS = [
  { src: '/paiement/wave.png', alt: 'Wave', w: 28, h: 28, cls: 'h-7 w-7 rounded object-cover' },
  { src: '/paiement/orange-money.png', alt: 'Orange Money', w: 28, h: 28, cls: 'h-7 w-7 rounded object-cover' },
  { src: '/paiement/visa.png', alt: 'Visa', w: 39, h: 15, cls: 'h-[15px] w-auto' },
  { src: '/paiement/mastercard.png', alt: 'Mastercard', w: 37, h: 24, cls: 'h-6 w-auto' },
];
import { CONTACT, SOCIAL_LINKS } from '@/shared/siteInfo';
import { useHasPublishedBlogPosts } from '@/lib/supabaseBlog';
import { usePublicInternationalInfo } from '@/lib/internationalPublic';
import { INTERNATIONAL_ROUTE } from '@/shared/internationalLinks';
import { Instagram, Facebook, Plus, Mail, MapPin, MessageCircle } from 'lucide-react';

function TikTokIcon({ size = 18, className = '' }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-5.2 1.73 2.89 2.89 0 0 1 2.31-4.64 2.93 2.93 0 0 1 .88.13V9.4a6.84 6.84 0 0 0-1-.05A6.33 6.33 0 0 0 5 20.1a6.34 6.34 0 0 0 10.86-4.43v-7a8.16 8.16 0 0 0 4.77 1.52v-3.4a4.85 4.85 0 0 1-1.04-.1z" />
    </svg>
  );
}

interface FooterLinkDef {
  label: string;
  /** In-app route; the link's href is its canonical URL (trailing slash for /info pages). */
  route: string;
}

// Each column is a plain array: insert an entry where it should appear
// (e.g. a conditional « Blog » link in ezialLinks).
const aideLinks: FooterLinkDef[] = [
  { label: 'Suivre ma commande', route: '/suivi' },
  { label: 'Aide & FAQ', route: '/info/centre-aide' },
  { label: 'Comment ça marche', route: '/info/comment-ca-marche' },
  { label: 'Livraison & retrait', route: '/info/livraison' },
  { label: 'Paiement', route: '/info/paiement' },
  { label: 'Retours & remboursements', route: '/info/retours' },
  { label: 'Nous contacter', route: '/info/contact' },
];

const ezialLinks: FooterLinkDef[] = [
  { label: 'À propos', route: '/info/a-propos' },
  { label: 'Devenir vendeur', route: '/devenir-vendeur' },
  { label: 'Tarifs vendeurs', route: '/info/tarifs-vendeurs' },
  { label: 'Conditions générales', route: '/info/conditions-generales' },
];

const legalLinks: FooterLinkDef[] = [
  { label: 'Confidentialité', route: '/info/confidentialite' },
  { label: 'Politique de résiliation', route: '/info/politique-de-resiliation' },
  { label: 'Mentions légales', route: '/info/mentions-legales' },
];

function hrefFor(route: string): string {
  return route.startsWith('/info/') || route === '/blog' || route === '/devenir-vendeur' || route === INTERNATIONAL_ROUTE ? `${route}/` : route;
}

const linkBase = 'text-sm text-white/75 hover:text-white hover:underline transition-colors';

// A real <a href> (followed by search engines, opens in a new tab with
// Ctrl/Cmd); a plain click navigates inside the app.
function FooterLink({ label, route }: FooterLinkDef) {
  const { navigate } = useApp();
  const onClick = (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    navigate(route);
  };
  return (
    <li>
      <a href={hrefFor(route)} onClick={onClick} className={linkBase}>{label}</a>
    </li>
  );
}

function FooterColumn({ title, links }: { title: string; links: FooterLinkDef[] }) {
  return (
    <div>
      <h3 className="text-xs font-semibold uppercase tracking-wider text-white/60 mb-3">{title}</h3>
      <ul className="space-y-2">
        {links.map((link) => <FooterLink key={link.route} {...link} />)}
      </ul>
    </div>
  );
}

function MobileAccordion({ title, links }: { title: string; links: FooterLinkDef[] }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="border-b border-white/15">
      <button
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="flex w-full items-center justify-between py-3 text-left"
      >
        <span className="text-sm font-semibold text-white">{title}</span>
        <Plus
          size={16}
          className={`text-white/50 transition-transform duration-300 ${open ? 'rotate-45' : ''}`}
          aria-hidden="true"
        />
      </button>
      <div className={`overflow-hidden transition-all duration-300 ${open ? 'max-h-96 pb-3' : 'max-h-0'}`}>
        <ul className="space-y-2">
          {links.map((link) => <FooterLink key={link.route} {...link} />)}
        </ul>
      </div>
    </div>
  );
}

const SOCIAL_ICONS: Record<(typeof SOCIAL_LINKS)[number]['id'], (size: number) => ReactNode> = {
  instagram: (size) => <Instagram size={size} aria-hidden="true" />,
  tiktok: (size) => <TikTokIcon size={size - 1} />,
  facebook: (size) => <Facebook size={size} aria-hidden="true" />,
};

const SocialIcons = ({ size = 17, wrapSize = 'h-9 w-9' }: { size?: number; wrapSize?: string }) => (
  <ul className="flex items-center gap-3">
    {SOCIAL_LINKS.map((social) => (
      <li key={social.id}>
        <a
          href={social.url}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`Ezial sur ${social.label} (nouvel onglet)`}
          className={`flex ${wrapSize} items-center justify-center rounded-full bg-white/10 text-white/70 hover:bg-white/20 hover:text-white transition-colors`}
        >
          {SOCIAL_ICONS[social.id](size)}
        </a>
      </li>
    ))}
  </ul>
);

const ContactRows = () => (
  <ul className="space-y-2.5">
    <li>
      <a href={`mailto:${CONTACT.email}`} className="flex items-center gap-2 text-sm text-white/75 hover:text-white hover:underline transition-colors">
        <Mail size={14} className="text-white/50 flex-shrink-0" aria-hidden="true" />
        <span><span className="block text-xs text-white/55">Service client</span>{CONTACT.email}</span>
      </a>
    </li>
    <li>
      <a href={CONTACT.phoneHref} target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 text-sm text-white/75 hover:text-white hover:underline transition-colors">
        <MessageCircle size={14} className="text-white/50 flex-shrink-0" aria-hidden="true" />
        <span><span className="block text-xs text-white/55">{CONTACT.phoneLabel} : message WhatsApp seulement, pas d’appel</span>{CONTACT.phone}</span>
      </a>
    </li>
    <li className="flex items-center gap-2 text-sm text-white/75">
      <MapPin size={14} className="text-white/50 flex-shrink-0" aria-hidden="true" /> {CONTACT.city}
    </li>
  </ul>
);

function BrandLink() {
  const { navigate } = useApp();
  return (
    <a
      href="/"
      onClick={(e) => {
        if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        navigate('/');
      }}
      className="inline-block font-display font-bold tracking-[0.25em] text-white text-xl select-none"
    >
      EZIAL
    </a>
  );
}

export default function Footer() {
  // « Blog » appears only once at least one article is published.
  const hasBlog = useHasPublishedBlogPosts();
  // « Livraison internationale » appears only while the offer is enabled in the database.
  const hasInternational = usePublicInternationalInfo()?.enabled === true;
  const ezialColumn = [
    ezialLinks[0],
    ...(hasBlog ? [{ label: 'Blog', route: '/blog' }] : []),
    ...(hasInternational ? [{ label: 'Livraison internationale', route: INTERNATIONAL_ROUTE }] : []),
    ...ezialLinks.slice(1),
  ];
  return (
    <footer className="mt-auto" style={{ backgroundColor: '#4A1223' }}>
      {/* Main footer content */}
      <div style={{ backgroundColor: '#5A0D1E' }}>
        <div className="container-page py-7 lg:py-9">
          {/* Desktop — 4 columns */}
          <div className="hidden lg:grid lg:grid-cols-4 lg:gap-10">
            {/* Column 1 — Brand */}
            <div className="space-y-3">
              <BrandLink />
              <p className="text-sm text-white/75 leading-relaxed max-w-xs">
                Votre marketplace mode, beauté, parfumerie et accessoires à Dakar.
              </p>
              <SocialIcons />
            </div>

            <FooterColumn title="Aide" links={aideLinks} />
            <FooterColumn title="Ezial" links={ezialColumn} />

            {/* Column 4 — Contact */}
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-white/60 mb-3">Contact</h3>
              <ContactRows />
            </div>
          </div>

          {/* Mobile — brand + accordions */}
          <div className="lg:hidden">
            <div className="space-y-2.5 mb-4">
              <BrandLink />
              <p className="text-sm text-white/75 leading-relaxed">
                Votre marketplace mode, beauté, parfumerie et accessoires à Dakar.
              </p>
              <SocialIcons size={18} wrapSize="h-10 w-10" />
            </div>

            {/* Contact — always visible */}
            <div className="mb-1 pb-3 border-b border-white/15">
              <ContactRows />
            </div>

            <MobileAccordion title="Aide" links={aideLinks} />
            <MobileAccordion title="Ezial" links={ezialColumn} />
          </div>

          {/* Payment methods */}
          <div className="mt-6 pt-5 border-t border-white/15">
            <p className="text-xs font-semibold uppercase tracking-wider text-white/60 mb-2.5">Moyens de paiement</p>
            {/* Logos sur fond blanc pour rester lisibles sur le bordeaux. */}
            <ul className="flex flex-wrap items-center gap-2.5">
              {PAYMENT_LOGOS.map((l) => (
                <li key={l.alt} className="flex h-10 items-center justify-center rounded-md bg-white px-2.5">
                  <img src={l.src} alt={l.alt} width={l.w} height={l.h} className={l.cls} loading="lazy" />
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>

      {/* Legal bottom bar */}
      <div className="border-t border-white/15">
        <div className="container-page py-4">
          <div className="flex flex-col sm:flex-row items-center justify-between gap-2.5">
            <p className="text-xs text-white/50">© 2026 Ezial</p>
            <ul className="flex flex-wrap items-center justify-center gap-x-5 gap-y-1.5">
              {legalLinks.map((link) => <FooterLink key={link.route} {...link} />)}
              <li><button type="button" onClick={openConsentChoices} className={linkBase}>Gérer mes cookies</button></li>
            </ul>
          </div>
        </div>
      </div>
    </footer>
  );
}
