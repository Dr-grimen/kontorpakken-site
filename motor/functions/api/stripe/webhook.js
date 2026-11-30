// POST /api/stripe/webhook – Stripe sier fra om betalinger og abonnement. Signaturen (Stripe-Signature) sjekkes på den
// rå kroppen med STRIPE_WEBHOOK_SECRET før noe leses. Hendelsene vi bryr oss om står i kjerne/stripe.js (HENDINGAR).
import { ok, feil } from '../../../kjerne/svar.js';
import { sjekkStripeSignatur, erHending, behandleHending, HENDINGAR } from '../../../kjerne/stripe.js';

export const MAKS_KROPP = 256_000;

export async function taImotWebhook({ request, env }, { na = Date.now(), fetch } = {}) {
  const hemmelighet = typeof env?.STRIPE_WEBHOOK_SECRET === 'string' ? env.STRIPE_WEBHOOK_SECRET.trim() : '';
  if (!hemmelighet) return feil(503, 'ikke_koblet_til', 'Betaling er ikke koblet til ennå.');
  if (Number(request.headers.get('Content-Length') || 0) > MAKS_KROPP) return feil(413, 'for_stor', 'Det ble sendt for mye tekst.');
  let kropp = '';
  try {
    kropp = await request.text();
  } catch {
    return feil(400, 'ugyldig_json', 'Vi klarte ikke å lese meldingen.');
  }
  if (kropp.length > MAKS_KROPP) return feil(413, 'for_stor', 'Det ble sendt for mye tekst.');
  const sig = await sjekkStripeSignatur({ hode: request.headers.get('Stripe-Signature'), kropp, hemmelighet, na });
  if (!sig.ok) return feil(400, sig.kode, sig.kode === 'for_gammel' ? 'Meldingen er for gammel.' : 'Signaturen mangler eller stemmer ikke.');
  let data;
  try {
    data = JSON.parse(kropp);
  } catch {
    return feil(400, 'ugyldig_json', 'Vi klarte ikke å lese meldingen.');
  }
  if (!erHending(data)) return feil(400, 'ugyldig', 'Ikke en Stripe-hendelse.');
  if (!HENDINGAR.includes(data.type)) return ok({ handling: 'ignorert', grunn: 'ukjent_type' });
  return ok(await behandleHending(env, data, { naMs: na, fetch }));
}

export function onRequestPost(context) {
  return taImotWebhook(context);
}

export function onRequest() {
  return feil(405, 'feil_metode', 'Bruk POST.');
}
