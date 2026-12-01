// /api/oversyn/ringing – Ringeren sine samtaler for kundene: lista (GET) og «legg til» (POST { kundeId, telefon, navn, grunn }).
import { ok, feil, lesJson, sammeOpphav } from '../../../kjerne/svar.js';
import { krevAdmin } from '../../../kjerne/okt.js';
import { nyId } from '../../../kjerne/lager.js';
import { hentKunde } from '../../../kjerne/kunde.js';
import { harRinger } from '../../../kjerne/pakker.js';
import { lesRingingInn, setningNyRinging, hentRinging, alleRinging, ringingUt, manglerRinger } from '../../../kjerne/ringer.js';
import { utringingErPa } from '../../../kjerne/utringing.js';

export async function hentRingingar({ request, env }, { na = Date.now() } = {}) {
  const stopp = await krevAdmin(env, request, na);
  if (stopp) return stopp;
  const liste = await alleRinging(env.DB);
  return ok({ pa: utringingErPa(env), mangler: manglerRinger(env), liste: liste.map(ringingUt) });
}

export async function leggTilRinging({ request, env }, { na = Date.now() } = {}) {
  if (!sammeOpphav(request)) return feil(403, 'feil_opphav', 'Må gjøres fra oversynet.');
  const stopp = await krevAdmin(env, request, na);
  if (stopp) return stopp;
  const lest = await lesJson(request, 4000);
  if (!lest.ok) return lest.svar;
  const kunde = await hentKunde(env.DB, typeof lest.data.kundeId === 'string' ? lest.data.kundeId : '');
  if (!kunde) return feil(404, 'ukjent_kunde', 'Velg en kunde.');
  if (!harRinger(kunde.pakke)) return feil(409, 'ingen_ringer', 'Kunden har ikke Ringeren i pakken sin.');
  const inn = lesRingingInn(lest.data);
  if (!inn.ok) return feil(400, 'ugyldig', 'Noen felt mangler eller er feil.', { felt: inn.felt });
  const id = nyId();
  await setningNyRinging(env.DB, { id, kundeId: kunde.id, ...inn.verdier, naMs: na }).run();
  const rad = await hentRinging(env.DB, id);
  return ok({ rad: ringingUt({ ...rad, firma: kunde.firma }) }, 201);
}

export function onRequestGet(context) {
  return hentRingingar(context);
}

export function onRequestPost(context) {
  return leggTilRinging(context);
}

export function onRequest() {
  return feil(405, 'feil_metode', 'Bruk GET eller POST.');
}
