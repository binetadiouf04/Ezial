// WhatsApp Cloud API (Meta) : outils purs, testables sans réseau. Aucun secret ici.
import { interpretSupplierReply } from './supplierReply.ts';
import type { SupplierInterpretation } from './supplierReply.ts';

const enc = new TextEncoder();

function toHex(buf: ArrayBuffer): string {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Signature Meta : « sha256=<hmac hex du corps brut avec le secret de l'application> », comparée à durée constante. */
export async function verifyMetaSignature(rawBody: string, header: string | null | undefined, appSecret: string): Promise<boolean> {
  if (!appSecret || !header || !header.startsWith('sha256=')) return false;
  const key = await crypto.subtle.importKey('raw', enc.encode(appSecret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const expected = toHex(await crypto.subtle.sign('HMAC', key, enc.encode(rawBody)));
  const given = header.slice('sha256='.length).toLowerCase();
  if (given.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ given.charCodeAt(i);
  return diff === 0;
}

export interface InboundMessage { id: string; from: string; text: string; interpretation: SupplierInterpretation }

/** Extrait les messages texte entrants d'une notification Meta. Les autres types (image, vocal…) sont gardés avec un texte neutre : l'administration les lit. */
export function parseMetaInbound(payload: unknown): InboundMessage[] {
  const out: InboundMessage[] = [];
  const entries = (payload as { entry?: unknown[] } | null)?.entry;
  if (!Array.isArray(entries)) return out;
  for (const e of entries) {
    const changes = (e as { changes?: unknown[] })?.changes;
    if (!Array.isArray(changes)) continue;
    for (const c of changes) {
      const messages = (c as { value?: { messages?: unknown[] } })?.value?.messages;
      if (!Array.isArray(messages)) continue;
      for (const m of messages as Array<Record<string, unknown>>) {
        const id = typeof m.id === 'string' ? m.id : '';
        const from = typeof m.from === 'string' ? m.from : '';
        if (!id || !from) continue;
        let text = '';
        if (m.type === 'text' && typeof (m.text as { body?: unknown })?.body === 'string') text = (m.text as { body: string }).body;
        else if (m.type === 'button' && typeof (m.button as { text?: unknown })?.text === 'string') text = (m.button as { text: string }).text;
        else text = `[message de type « ${String(m.type ?? 'inconnu').slice(0, 20)} » : à lire dans WhatsApp]`;
        const interpretation = m.type === 'text' || m.type === 'button' ? interpretSupplierReply(text) : interpretSupplierReply('');
        out.push({ id, from: from.startsWith('+') ? from : `+${from}`, text: text.slice(0, 4000), interpretation });
      }
    }
  }
  return out;
}

export interface OutboundItem { name: string; quantity: number; options?: Record<string, unknown> | unknown[] | null; imagePath?: string | null }

function optionsText(options: OutboundItem['options']): string {
  if (!options || typeof options !== 'object') return '';
  const vals = Array.isArray(options) ? options : Object.values(options);
  const parts = vals.map((v) => (typeof v === 'string' || typeof v === 'number' ? String(v) : '')).filter(Boolean);
  return parts.length ? ` (${parts.join(', ')})` : '';
}

/** Une ligne par produit : « 2 × Chemise (M, Bleu) ». Jamais de prix. */
export function productsLine(items: OutboundItem[]): string {
  return items.map((i) => `${i.quantity} × ${String(i.name).replace(/[\n\r\t]+/g, ' ').slice(0, 80)}${optionsText(i.options)}`).join(' ; ').slice(0, 900);
}

export interface TemplateConfig { requestTemplate: string; reminderTemplate: string; language: string }

/** Corps de l'appel Cloud API (modèle approuvé). Demande : photo du premier produit en en-tête. Rappel : texte seul. */
export function buildTemplatePayload(
  ctx: { kind: 'request' | 'reminder'; to: string; reference: string; items: OutboundItem[] },
  cfg: TemplateConfig,
  imageUrl: string | null,
): Record<string, unknown> {
  const components: unknown[] = [];
  if (ctx.kind === 'request' && imageUrl) components.push({ type: 'header', parameters: [{ type: 'image', image: { link: imageUrl } }] });
  components.push({
    type: 'body',
    parameters: ctx.kind === 'request'
      ? [{ type: 'text', text: ctx.reference }, { type: 'text', text: productsLine(ctx.items) }]
      : [{ type: 'text', text: ctx.reference }],
  });
  return {
    messaging_product: 'whatsapp',
    to: ctx.to.replace(/^\+/, ''),
    type: 'template',
    template: { name: ctx.kind === 'request' ? cfg.requestTemplate : cfg.reminderTemplate, language: { code: cfg.language }, components },
  };
}
