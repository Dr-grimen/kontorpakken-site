// POST /api/oversyn/utringing/{id}/epost – sender e-posten med lenke til bedriften Erik snakket med.
import { ok, feil, sammeOpphav } from '../../../../../kjerne/svar.js';
import { krevAdmin } from '../../../../../kjerne/okt.js';
import { iso } from '../../../../../kjerne/lager.js';
import { hentUtringing, setningOppdaterUtringing, utringingUt } from '../../../../../kjerne/utringing.js';
import { sendEpost, erEpostadresse } from '../../../../../kjerne/epost.js';
import { pitchEpost } from '../../../../../kjerne/epostmalar.js';

export async function sendPitch({ request, env, params }, { na = Date.now(), fetch } = {}) {
  if (!sammeOpphav(request)) return feil(403, 'feil_opphav', 'Må gjøres fra oversynet.');
  const stopp = await krevAdmin(env, request, na);
  if (stopp) return stopp;
  const rad = await hentUtringing(env.DB, params?.id);
  if (!rad) return feil(404, 'finnes_ikke', 'Vi fant ikke bedriften i lista.');
  if (!erEpostadresse(rad.epost)) return feil(409, 'mangler_epost', 'Bedriften har ingen e-postadresse i lista.');
  const e = pitchEpost({ firma: rad.firma, kontakt: rad.kontakt, nettside: env?.NETTSIDE });
  const r = await sendEpost(env, { til: rad.epost, emne: e.emne, tekst: e.tekst, html: e.html, naMs: na }, fetch ? { fetch } : {});
  await setningOppdaterUtringing(env.DB, rad.id, { epost_sendt: iso(na), onsker: 'lenke' }, na).run();
  return ok({ rad: utringingUt(await hentUtringing(env.DB, rad.id)), sendt: r.sendt, status: r.status, feil: r.feil || '' });
}

export function onRequestPost(context) {
  return sendPitch(context);
}

export function onRequest() {
  return feil(405, 'feil_metode', 'Bruk POST.');
}
