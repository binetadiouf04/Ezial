// Adaptateur WhatsApp Business Cloud API (Meta) pour whatsapp-dispatch.
// Secrets (Supabase → Edge Functions → Secrets) : WHATSAPP_CLOUD_TOKEN (jeton permanent), WHATSAPP_PHONE_NUMBER_ID,
// WHATSAPP_TEMPLATE_LANGUAGE (défaut « fr »). WHATSAPP_PROVIDER=meta pour l'activer.
// Seuls des MODÈLES approuvés par Meta sont envoyés (un message initié par l'entreprise l'exige) : si un type n'a pas
// son modèle (WHATSAPP_TEMPLATE_*), l'envoi est refusé définitivement, jamais de texte libre.
import type { SendResult, WhatsAppMessage, WhatsAppProvider } from './core.ts';

type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

export class MetaCloudProvider implements WhatsAppProvider {
  name = 'meta';
  private token: string;
  private phoneNumberId: string;
  private language: string;
  private fetcher: FetchLike;

  constructor(
    token: string,
    phoneNumberId: string,
    language = 'fr',
    fetcher: FetchLike = (url, init) => fetch(url, init) as unknown as ReturnType<FetchLike>,
  ) {
    this.token = token;
    this.phoneNumberId = phoneNumberId;
    this.language = language;
    this.fetcher = fetcher;
  }

  isReady(): { ready: boolean; reason?: string } {
    if (!this.token) return { ready: false, reason: 'WHATSAPP_CLOUD_TOKEN manquant.' };
    if (!this.phoneNumberId) return { ready: false, reason: 'WHATSAPP_PHONE_NUMBER_ID manquant.' };
    return { ready: true };
  }

  async send(msg: WhatsAppMessage): Promise<SendResult> {
    if (!msg.templateId) return { ok: false, retryable: false, error: `Modèle WhatsApp non configuré pour « ${msg.kind} ».` };
    const body = {
      messaging_product: 'whatsapp',
      to: msg.to.replace(/^\+/, ''),
      type: 'template',
      template: {
        name: msg.templateId,
        language: { code: this.language },
        components: msg.params.length ? [{ type: 'body', parameters: msg.params.map((text) => ({ type: 'text', text })) }] : [],
      },
    };
    try {
      const res = await this.fetcher(`https://graph.facebook.com/v21.0/${this.phoneNumberId}/messages`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${this.token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = (await res.json().catch(() => ({}))) as { messages?: { id?: string }[]; error?: { message?: string } };
      const id = data?.messages?.[0]?.id;
      if (res.ok && id) return { ok: true, providerMessageId: id };
      // 5xx et 429 : on réessaie ; le reste (numéro invalide, modèle refusé…) est définitif.
      const temporary = res.status >= 500 || res.status === 429;
      return { ok: false, retryable: temporary, error: `HTTP ${res.status} ${String(data?.error?.message ?? '').slice(0, 200)}` };
    } catch {
      // Réseau : le message a pu partir. Ne pas renvoyer à l'aveugle.
      return { ok: false, retryable: false, error: 'Réseau : résultat incertain, vérifier dans WhatsApp avant de relancer.' };
    }
  }
}
