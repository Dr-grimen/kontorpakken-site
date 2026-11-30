// POST /api/oversyn/utringing/{id}/ring – Erik ringer bedriften. Står UTRINGING_PA på «nei», svarer vi 403 uten å
// kontakte ElevenLabs. Raden får status «ringer» og samtale-id-en; utfallet kommer fra verktøyet og etter-sjekken.
import { ok, feil, sammeOpphav } from '../../../../../kjerne/svar.js';
import { krevAdmin } from '../../../../../kjerne/okt.js';
import { iso } from '../../../../../kjerne/lager.js';
import { utringingErPa, manglerUtringing, hentUtringing, ringOpp, setningOppdaterUtringing, utringingUt } from '../../../../../kjerne/utringing.js';

export const MELDING_AV = 'Utringing er slått av. Ingen samtaler går ut før UTRINGING_PA står på «ja» og koden er lagt ut på nytt.';

export async function ringUt({ request, env, params }, { na = Date.now(), fetch } = {}) {
  if (!sammeOpphav(request)) return feil(403, 'feil_opphav', 'Må gjøres fra oversynet.');
  const stopp = await krevAdmin(env, request, na);
  if (stopp) return stopp;
  if (!utringingErPa(env)) return feil(403, 'utringing_av', MELDING_AV);
  const mangler = manglerUtringing(env);
  if (mangler.length) return feil(503, 'mangler_oppsett', 'Utringingen er ikke satt opp ennå.', { mangler });
  const rad = await hentUtringing(env.DB, params?.id);
  if (!rad) return feil(404, 'finnes_ikke', 'Vi fant ikke bedriften i lista.');
  if (rad.status === 'ringer') return feil(409, 'pagar', 'Erik ringer dit allerede.');
  const svar = await ringOpp(env, rad, fetch ? { fetch } : {});
  if (!svar.ok) {
    await setningOppdaterUtringing(env.DB, rad.id, { status: 'feil', notat: svar.melding || svar.feil }, na).run();
    if (svar.feil === 'mangler_oppsett') return feil(503, 'mangler_oppsett', 'Utringingen er ikke satt opp ennå.', { mangler: svar.mangler });
    return feil(502, svar.feil === 'avvist' ? 'avvist' : 'elevenlabs', svar.melding || 'ElevenLabs tok ikke imot samtalen.', { rad: utringingUt(await hentUtringing(env.DB, rad.id)) });
  }
  await setningOppdaterUtringing(env.DB, rad.id, { status: 'ringer', samtale_id: svar.samtaleId, ringt: iso(na), resultat: '', notat: '', onsker: '' }, na).run();
  return ok({ rad: utringingUt(await hentUtringing(env.DB, rad.id)) });
}

export function onRequestPost(context) {
  return ringUt(context);
}

export function onRequest() {
  return feil(405, 'feil_metode', 'Bruk POST.');
}
