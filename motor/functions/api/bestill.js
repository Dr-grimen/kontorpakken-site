// GET /api/bestill?pakke=liten|middels|stor – «Bestill»-knappene på dataindokalo.site peker hit. Lager en betalingsside
// hos Stripe (abonnement) og sender kunden dit (303). Går noe galt, sendes kunden til bestill-feil.html på nettsiden.
import { feil } from '../../kjerne/svar.js';
import { lagKasse } from '../../kjerne/stripe.js';
import { pakke } from '../../kjerne/pakker.js';
import { trygtOpphav } from '../../kjerne/epostmalar.js';

function videre(til) {
  return new Response(null, { status: 303, headers: { Location: til, 'Cache-Control': 'no-store' } });
}

export async function startBestilling({ request, env }, { fetch } = {}) {
  const nettside = trygtOpphav(env?.NETTSIDE);
  let pakkeId = '';
  try {
    pakkeId = new URL(request.url).searchParams.get('pakke') || '';
  } catch {
    pakkeId = '';
  }
  if (!pakke(pakkeId)) return videre(`${nettside}/#priser`);
  try {
    const kasse = await lagKasse(env, { pakkeId, nettside }, fetch ? { fetch } : {});
    return videre(kasse.url);
  } catch {
    return videre(`${nettside}/bestill-feil.html`);
  }
}

export function onRequestGet(context) {
  return startBestilling(context);
}

export function onRequest() {
  return feil(405, 'feil_metode', 'Bruk GET.');
}
