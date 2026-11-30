// POST /api/oversyn/epost/{id}/send – sender en e-post i utboksen på nytt (etter feil, eller når sending var slått av).
import { ok, feil, sammeOpphav } from '../../../../../kjerne/svar.js';
import { krevAdmin } from '../../../../../kjerne/okt.js';
import { sendIgjen, sendingPa } from '../../../../../kjerne/epost.js';

export async function sendPaNytt({ request, env, params }, { na = Date.now(), fetch } = {}) {
  if (!sammeOpphav(request)) return feil(403, 'feil_opphav', 'Må gjøres fra oversynet.');
  const stopp = await krevAdmin(env, request, na);
  if (stopp) return stopp;
  if (!sendingPa(env)) return feil(409, 'sending_av', 'E-postsending er slått av (EPOST_SEND_DISABLED).');
  const r = await sendIgjen(env, params?.id, { naMs: na, ...(fetch ? { fetch } : {}) });
  if (r.feil === 'finnes_ikke') return feil(404, 'finnes_ikke', 'Vi fant ikke e-posten.');
  if (r.feil === 'alt_sendt') return feil(409, 'alt_sendt', 'E-posten er allerede sendt.');
  return ok({ sendt: r.sendt, status: r.status, feil: r.feil || '' });
}

export function onRequestPost(context) {
  return sendPaNytt(context);
}

export function onRequest() {
  return feil(405, 'feil_metode', 'Bruk POST.');
}
