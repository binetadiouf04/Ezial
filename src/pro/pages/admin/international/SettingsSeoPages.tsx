import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { ExternalLink, Loader2, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { INTERNATIONAL_PATH, countrySlug } from '@/shared/internationalLinks';
import {
  fetchIntlSeoAdmin, saveIntlSeoPage,
  type IntlSeoAdmin, type IntlSeoFaqItem, type IntlSeoPage, type IntlSeoPageData,
} from '@/lib/supabaseInternationalSeoAdmin';
import { Badge, ErrorNote, Field, Spinner, SuccessNote, btnSm, btnSmPrimary, inputSm } from './ui';

// Réglages › Pages SEO : textes facultatifs des pages publiques /livraison-internationale/ (page principale et pays).
// Sans texte saisi, les pages sont rédigées automatiquement à partir de la configuration ; la base valide les longueurs.

const PUBLIC_BASE = 'https://www.ezial.net';
const MAX_FAQ = 10;
const EMPTY: IntlSeoPageData = { title: '', description: '', h1: '', intro: '', faq: [] };
const AUTO = 'Laisser vide : texte automatique';

function toForm(page: IntlSeoPage | undefined): IntlSeoPageData {
  if (!page) return EMPTY;
  return { title: page.title ?? '', description: page.description ?? '', h1: page.h1 ?? '', intro: page.intro ?? '', faq: page.faq.map((f) => ({ ...f })) };
}

/** Compteur « x/max » : orange si le texte saisi sort des limites acceptées par la base. */
function Counter({ value, min = 0, max }: { value: string; min?: number; max: number }) {
  const n = value.trim().length;
  const bad = n > 0 && (n < min || n > max);
  return <span className={`text-[11px] tabular-nums ${bad ? 'font-medium text-amber-700' : 'text-ink/40'}`}>{n}/{max}</span>;
}

function LabelWithCounter({ label, counter }: { label: string; counter: ReactNode }) {
  return <span className="flex items-baseline justify-between gap-2"><span>{label}</span>{counter}</span>;
}

export default function SettingsSeoPages() {
  const [info, setInfo] = useState<IntlSeoAdmin | null>(null);
  const [supported, setSupported] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [key, setKey] = useState('main');
  const [form, setForm] = useState<IntlSeoPageData>(EMPTY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');

  const load = useCallback(async () => {
    const res = await fetchIntlSeoAdmin();
    if (!res.supported) { setSupported(false); return; }
    if (res.error) { setLoadError(res.error); return; }
    setLoadError('');
    setInfo(res.data ?? null);
  }, []);

  useEffect(() => { void load(); }, [load]);

  const page = info?.pages.find((p) => p.key === key);
  useEffect(() => { setForm(toForm(page)); }, [page]);

  if (!supported) return <p className="text-sm text-ink/55">Les pages SEO internationales ne sont pas encore disponibles sur cette base.</p>;
  if (loadError && !info) return <ErrorNote message={loadError} />;
  if (!info) return <Spinner />;

  const country = key === 'main' ? null : info.countries.find((c) => c.code === key) ?? null;
  const published = key === 'main' ? info.enabled : !!country?.published;
  const publicUrl = `${PUBLIC_BASE}${INTERNATIONAL_PATH}${country ? `${countrySlug(country)}/` : ''}`;
  const statusLabel = (isMain: boolean, ok: boolean) => (ok ? 'Publiée' : isMain ? 'Non publiée — offre désactivée' : 'Non publiée — pays inactif ou incomplet');

  const set = (k: 'title' | 'description' | 'h1' | 'intro') => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const setFaq = (i: number, patch: Partial<IntlSeoFaqItem>) => setForm((f) => ({ ...f, faq: f.faq.map((x, j) => (j === i ? { ...x, ...patch } : x)) }));
  const addFaq = () => setForm((f) => (f.faq.length >= MAX_FAQ ? f : { ...f, faq: [...f.faq, { q: '', a: '' }] }));
  const removeFaq = (i: number) => setForm((f) => ({ ...f, faq: f.faq.filter((_, j) => j !== i) }));

  const select = (next: string) => { setKey(next); setError(''); setDone(''); };

  const submit = async (data: IntlSeoPageData, success: string) => {
    setBusy(true); setError(''); setDone('');
    const payload: IntlSeoPageData = {
      title: data.title.trim(), description: data.description.trim(), h1: data.h1.trim(), intro: data.intro.trim(),
      faq: data.faq.map((f) => ({ q: f.q.trim(), a: f.a.trim() })).filter((f) => f.q || f.a),
    };
    const res = await saveIntlSeoPage(key, payload);
    if (res.error) { setError(res.error); setBusy(false); return; }
    await load();
    setDone(res.reset ? 'Textes automatiques rétablis pour cette page.' : success);
    setBusy(false);
  };

  const reset = () => {
    const name = country ? `la page ${country.name}` : 'la page principale';
    if (!window.confirm(`Revenir aux textes automatiques pour ${name} ? Les textes saisis (titre, description, H1, introduction, questions) seront effacés.`)) return;
    void submit(EMPTY, 'Textes automatiques rétablis pour cette page.');
  };

  const updatedAt = page?.updatedAt ? new Date(page.updatedAt) : null;

  return (
    <div className="space-y-4 text-sm">
      <div className="space-y-1.5 rounded-lg bg-ink/5 p-3 text-xs text-ink/65">
        <p>Les pages publiques <span className="break-all font-medium text-ink">/livraison-internationale/</span> et <span className="break-all font-medium text-ink">/livraison-internationale/&lt;pays&gt;/</span> sont générées automatiquement depuis la configuration : villes, tarifs, délais, points de retrait et catégories expédiables.</p>
        <p>Une page pays n’est publiée que si le pays est actif, possède au moins une ville complète et que l’offre Ezial International est activée.</p>
        <p>Les textes ci-dessous sont facultatifs et remplacent les textes automatiques. La mise en ligne des pages statiques et du sitemap se fait automatiquement dans l’heure qui suit (reconstruction du site).</p>
      </div>

      <div className="space-y-2">
        <Field label="Page à modifier">
          <select className={inputSm} value={key} onChange={(e) => select(e.target.value)} disabled={busy}>
            <option value="main">Page principale ({statusLabel(true, info.enabled)})</option>
            {info.countries.map((c) => <option key={c.code} value={c.code}>{c.name} ({statusLabel(false, c.published)})</option>)}
          </select>
        </Field>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={published ? 'green' : 'amber'}>{statusLabel(key === 'main', published)}</Badge>
          {page ? <Badge tone="violet">Textes personnalisés</Badge> : <Badge>Textes automatiques</Badge>}
          {published && (
            <a href={publicUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs font-medium text-burgundy hover:underline">
              Voir la page <ExternalLink size={12} />
            </a>
          )}
        </div>
        {!published && <p className="text-xs text-ink/50">Vous pouvez préparer les textes dès maintenant : ils seront utilisés dès que la page sera publiée.</p>}
        {updatedAt && <p className="text-xs text-ink/50">Dernière modification : {updatedAt.toLocaleString('fr-FR', { dateStyle: 'long', timeStyle: 'short' })}</p>}
      </div>

      <p className="rounded-lg border border-line p-3 text-xs text-ink/55">
        Bonnes pratiques : utilisez les mots réellement recherchés (Sénégal, Dakar, le nom du pays, la catégorie de produits), des phrases factuelles qui se comprennent seules, sans répéter les mots-clés. Ne promettez jamais un délai, un prix ou une ville qui ne sont pas configurés.
      </p>

      <div className="grid gap-3">
        <Field label={<LabelWithCounter label="Titre SEO (10 à 60 caractères)" counter={<Counter value={form.title} min={10} max={60} />} />}>
          <input className={inputSm} value={form.title} onChange={set('title')} placeholder={AUTO} maxLength={80} />
        </Field>
        <Field label={<LabelWithCounter label="Meta description (50 à 160 caractères)" counter={<Counter value={form.description} min={50} max={160} />} />}>
          <textarea className={`${inputSm} min-h-[4.5rem]`} rows={3} value={form.description} onChange={set('description')} placeholder={AUTO} maxLength={200} />
        </Field>
        <Field label={<LabelWithCounter label="Titre de la page H1 (5 à 90 caractères)" counter={<Counter value={form.h1} min={5} max={90} />} />}>
          <input className={inputSm} value={form.h1} onChange={set('h1')} placeholder={AUTO} maxLength={120} />
        </Field>
        <Field label={<LabelWithCounter label="Introduction (1 200 caractères au plus)" counter={<Counter value={form.intro} max={1200} />} />}
          hint="Une ligne vide sépare les paragraphes.">
          <textarea className={`${inputSm} min-h-[8rem]`} rows={6} value={form.intro} onChange={set('intro')} placeholder={AUTO} maxLength={1400} />
        </Field>
      </div>

      <div className="space-y-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="font-medium text-ink">Questions fréquentes ajoutées</h3>
          <span className="text-[11px] text-ink/40">{form.faq.length}/{MAX_FAQ}</span>
        </div>
        <p className="text-xs text-ink/50">Elles s’ajoutent aux questions générées automatiquement. Question : 5 à 200 caractères ; réponse : 10 à 1 000 caractères.</p>
        {form.faq.map((f, i) => (
          <div key={i} className="space-y-2 rounded-lg border border-line p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-ink/60">Question {i + 1}</span>
              <button type="button" className="flex-shrink-0 rounded-full p-2 text-ink/45 hover:bg-ink/5" aria-label={`Supprimer la question ${i + 1}`} onClick={() => removeFaq(i)} disabled={busy}>
                <Trash2 size={14} />
              </button>
            </div>
            <Field label={<LabelWithCounter label="Question" counter={<Counter value={f.q} min={5} max={200} />} />}>
              <input className={inputSm} value={f.q} onChange={(e) => setFaq(i, { q: e.target.value })} placeholder="ex. Combien coûte la livraison vers la France ?" maxLength={240} />
            </Field>
            <Field label={<LabelWithCounter label="Réponse" counter={<Counter value={f.a} min={10} max={1000} />} />}>
              <textarea className={`${inputSm} min-h-[5rem]`} rows={3} value={f.a} onChange={(e) => setFaq(i, { a: e.target.value })} placeholder="Réponse directe dès la première phrase." maxLength={1100} />
            </Field>
          </div>
        ))}
        <button type="button" className={btnSm} onClick={addFaq} disabled={busy || form.faq.length >= MAX_FAQ}>
          <Plus size={14} /> Ajouter une question
        </button>
      </div>

      <div className="flex flex-wrap gap-2">
        <button type="button" className={btnSmPrimary} disabled={busy} onClick={() => void submit(form, 'Textes enregistrés. Les pages en ligne seront mises à jour dans l’heure.')}>
          {busy && <Loader2 size={14} className="animate-spin" />} Enregistrer
        </button>
        <button type="button" className={btnSm} disabled={busy || !page} onClick={reset}>
          <RotateCcw size={14} /> Revenir aux textes automatiques
        </button>
      </div>
      <ErrorNote message={error} />
      <SuccessNote message={done} />
    </div>
  );
}
