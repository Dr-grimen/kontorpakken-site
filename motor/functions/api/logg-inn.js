// POST /api/logg-inn { passord } – bare Sondre. Passordet sjekkes mot ADMIN_PASSORD_HASH; høyst 10 forsøk per
// kvarter fra samme sted. Svaret setter økt-kaken (12 timer).
import { ok, feil, lesJson, sammeOpphav, klientIp } from '../../kjerne/svar.js';
import { sjekkPassord, lagOktVerdi, kakeHode, sjekkForsok, registrerForsok, nullstillForsok } from '../../kjerne/okt.js';

export async function loggInn({ request, env }, { na = Date.now() } = {}) {
  if (!sammeOpphav(request)) return feil(403, 'feil_opphav', 'Innloggingen må gjøres fra oversynet.');
  const hash = typeof env?.ADMIN_PASSORD_HASH === 'string' ? env.ADMIN_PASSORD_HASH.trim() : '';
  if (!hash || typeof env?.OKT_HEMMELIGHET !== 'string' || env.OKT_HEMMELIGHET.length < 16) return feil(503, 'ikke_satt_opp', 'Oversynet har ikke fått passord ennå.');
  const ip = klientIp(request);
  const forsok = await sjekkForsok(env.DB, ip, na);
  if (!forsok.ok) return feil(429, 'for_mange_forsok', 'For mange forsøk. Vent litt og prøv igjen.', { ventSek: forsok.ventSek }, { 'Retry-After': String(forsok.ventSek) });
  const lest = await lesJson(request, 4000);
  if (!lest.ok) return lest.svar;
  const passord = typeof lest.data.passord === 'string' ? lest.data.passord : '';
  if (!(await sjekkPassord(passord, hash))) {
    await registrerForsok(env.DB, ip, na);
    return feil(401, 'feil_passord', 'Feil passord.');
  }
  await nullstillForsok(env.DB, ip);
  return ok({ innlogget: true }, 200, { 'Set-Cookie': kakeHode(request, await lagOktVerdi(env, na)) });
}

export function onRequestPost(context) {
  return loggInn(context);
}

export function onRequest() {
  return feil(405, 'feil_metode', 'Bruk POST.');
}
