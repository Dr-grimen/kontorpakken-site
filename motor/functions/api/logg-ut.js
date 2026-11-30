import { ok, feil, sammeOpphav } from '../../kjerne/svar.js';
import { kakeHode } from '../../kjerne/okt.js';

export function loggUt({ request }) {
  if (!sammeOpphav(request)) return feil(403, 'feil_opphav', 'Utloggingen må gjøres fra oversynet.');
  return ok({ innlogget: false }, 200, { 'Set-Cookie': kakeHode(request, '', 0) });
}

export function onRequestPost(context) {
  return loggUt(context);
}

export function onRequest() {
  return feil(405, 'feil_metode', 'Bruk POST.');
}
