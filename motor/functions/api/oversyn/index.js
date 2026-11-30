// GET /api/oversyn – alt Sondre ser: kundene, utboksen og utringingen. Rydder gamle samtaler og gammel utboks i samme slengen.
import { ok, feil } from '../../../kjerne/svar.js';
import { krevAdmin } from '../../../kjerne/okt.js';
import { alleKunder, kundeUt } from '../../../kjerne/kunde.js';
import { utboksListe, sendingPa } from '../../../kjerne/epost.js';
import { alleUtringingar, utringingUt, utringingErPa, manglerUtringing, lukkGamleSamtaler } from '../../../kjerne/utringing.js';
import { slettGammelt } from '../../../kjerne/lager.js';
import { trygtOpphav } from '../../../kjerne/epostmalar.js';

export async function hentOversyn({ request, env }, { na = Date.now(), fetch } = {}) {
  const stopp = await krevAdmin(env, request, na);
  if (stopp) return stopp;
  const db = env.DB;
  try {
    await lukkGamleSamtaler(env, db, { naMs: na, ...(fetch ? { fetch } : {}) });
    await slettGammelt(db, na);
  } catch {
    // rydding skal aldri stoppe oversynet
  }
  const [kunder, utboks, utringing] = await Promise.all([alleKunder(db), utboksListe(db), alleUtringingar(db)]);
  return ok({
    nettside: trygtOpphav(env?.NETTSIDE),
    epostPa: sendingPa(env),
    epostFra: typeof env?.EPOST_FRA === 'string' ? env.EPOST_FRA : '',
    kunder: kunder.map((k) => kundeUt(k, env)),
    utboks,
    utringing: { pa: utringingErPa(env), mangler: manglerUtringing(env), liste: utringing.map(utringingUt) },
  });
}

export function onRequestGet(context) {
  return hentOversyn(context);
}

export function onRequest() {
  return feil(405, 'feil_metode', 'Bruk GET.');
}
