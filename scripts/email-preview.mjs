// Aperçu des e-mails transactionnels Ezial (aucune donnée de production, aucun envoi).
// Usage : node --experimental-strip-types scripts/email-preview.mjs [dossier de sortie] [--local-images]
//   --local-images : remplace les photos produits par des vignettes locales (aperçu hors ligne).
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { buildOrderConfirmation } from '../supabase/functions/_shared/email/orderConfirmation.ts';

const out = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : 'email-preview';
const local = process.argv.includes('--local-images');
mkdirSync(out, { recursive: true });

const dataUri = (dir) => (f) => `data:image/png;base64,${readFileSync(`${dir}/${f}`).toString('base64')}`;
const asset = dataUri('public/email');
const paymentAsset = dataUri('public/paiement');
const photo = (p, fallback) => (local ? dataUri('scripts/email-preview-assets')(fallback) : `https://lkqezdrdbogtborgjvlw.supabase.co/storage/v1/object/public/product-images/${p}`);

const data = {
  firstName: 'Bineta',
  orderNumber: 'EZI-261219-000081',
  orderUrl: 'https://www.ezial.net/compte/commande/EZI-261219-000081',
  invoiceUrl: 'https://www.ezial.net/compte/commande/EZI-261219-000081',
  createdAt: new Date('2026-12-19T14:20:00Z'),
  step: 0,
  items: [
    { shop: 'Kimo.Taar', name: 'Cape menteau', options: 'Taille : M', qty: '1', price: 15000, imageUrl: photo('00777eb3-932e-4618-815c-0c8ff2814b2e/df8b1319-eead-4dcd-a442-68a8547bc815/0-6gd0db-photo-1796241010082.jpg', 'ph1.png') },
    { shop: 'Kimo.Taar', name: 'Longsleeve oversize', options: 'Taille : L · Couleur : Noir', qty: '1', price: 13000, imageUrl: photo('00777eb3-932e-4618-815c-0c8ff2814b2e/20bb8c88-a11b-4c9d-af07-b90b0f01795b/1-vhtxp8-photo-1796240726539.jpg', 'ph2.png') },
    { shop: 'Secret Botanique', name: 'Gamme Gluta Glow', qty: '2', price: 16000, imageUrl: photo('b6eb7fca-ca83-4826-95a4-4f29ba446edd/834a142c-548b-4685-9128-a902c47597dd/0-v70yn7-photo-1795648376364.jpg', 'ph3.png') },
  ],
  subtotal: 44000,
  promoCode: 'BIENVENUE',
  promoDiscount: 4400,
  delivery: 1500,
  total: 41100,
  payment: { label: 'Orange Money', logo: 'orange-money' },
  delivery_: {
    name: 'Bineta Diouf',
    addressRaw: 'Marché HLM 5, Rue HLM-173, HLM 5, Commune de HLM, Arrondissement de Grand Dakar, Dakar, Région de Dakar, 13500, Sénégal',
    phone: '+221 77 000 00 00',
    mode: 'Livraison à domicile',
    eta: '4 à 48 h',
  },
};
const social = { instagram: 'https://www.instagram.com/ezialmarket/', tiktok: 'https://www.tiktok.com/@ezial_marketplace' };

for (const dark of [false, true]) {
  const r = buildOrderConfirmation(data, asset, { forceDark: dark, paymentAsset, social });
  writeFileSync(`${out}/confirmation-${dark ? 'sombre' : 'clair'}.html`, r.html);
  if (!dark) writeFileSync(`${out}/confirmation.txt`, r.text);
}
console.log('ok', out);
