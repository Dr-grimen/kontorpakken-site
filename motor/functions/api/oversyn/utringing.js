// /api/oversyn/utringing – lista over bedrifter Erik skal ringe (GET) og «legg til» (POST { telefon, firma, kontakt }).
import { ok, feil, lesJson, sammeOpphav } from '../../../kjerne/svar.js';
import { krevAdmin } from '../../../kjerne/okt.js';
import { nyId } from '../../../kjerne/lager.js';
import { utringingErPa, manglerUtringing, lesUtringingInn, setningNyUtringing, hentUtringing, alleUtringingar, utringingUt } from '../../../kjerne/utringing.js';

export async function hentUtringingar({ request, env }, { na = Date.now() } = {}) {
  const stopp = await krevAdmin(env, request, na);
  if (stopp) return stopp;
  const liste = await alleUtringingar(env.DB);
  return ok({ pa: utringingErPa(env), mangler: manglerUtringing(env), liste: liste.map(utringingUt) });
}

export async function leggTil({ request, env }, { na = Date.now() } = {}) {
  if (!sammeOpphav(request)) return feil(403, 'feil_opphav', 'Må gjøres fra oversynet.');
  const stopp = await krevAdmin(env, request, na);
  if (stopp) return stopp;
  const lest = await lesJson(request, 4000);
  if (!lest.ok) return lest.svar;
  const inn = lesUtringingInn(lest.data);
  if (!inn.ok) return feil(400, 'ugyldig', 'Noen felt mangler eller er feil.', { felt: inn.felt });
  const id = nyId();
  await setningNyUtringing(env.DB, { id, ...inn.verdier, naMs: na }).run();
  return ok({ rad: utringingUt(await hentUtringing(env.DB, id)) }, 201);
}

export function onRequestGet(context) {
  return hentUtringingar(context);
}

export function onRequestPost(context) {
  return leggTil(context);
}

export function onRequest() {
  return feil(405, 'feil_metode', 'Bruk GET eller POST.');
}
