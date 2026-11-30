// POST /api/kall/utringing-resultat – verktøyet kontorpakken_utringing_resultat hos ElevenLabs: Erik sender utfallet
// før han legger på. Bearer KALL_NOKKEL. Kropp: { utringing_id, samtale_id, resultat, onsker, epost, notat }.
import { ok, feil, lesJson } from '../../../kjerne/svar.js';
import { likTekst } from '../../../kjerne/okt.js';
import { hentUtringing, hentUtringingSamtale, lesResultatInn, setningOppdaterUtringing } from '../../../kjerne/utringing.js';

export const MELDING = Object.freeze({
  lenke: 'Utfallet er notert. Si at e-posten med lenken kommer i løpet av dagen, takk for tiden og avslutt.',
  samtale: 'Utfallet er notert. Si at Sondre ringer i løpet av en virkedag, takk for tiden og avslutt.',
  ingen: 'Utfallet er notert. Takk for tiden og avslutt.',
});

export function harNokkel(request, env) {
  const ventet = typeof env?.KALL_NOKKEL === 'string' ? env.KALL_NOKKEL.trim() : '';
  if (!ventet) return false;
  const hode = request.headers.get('Authorization') || '';
  if (!hode.startsWith('Bearer ')) return false;
  return likTekst(hode.slice(7).trim(), ventet);
}

export async function taImotResultat({ request, env }, { na = Date.now() } = {}) {
  if (!harNokkel(request, env)) return feil(401, 'ingen_tilgang', 'Nøkkelen mangler eller stemmer ikke.');
  const lest = await lesJson(request, 8000);
  if (!lest.ok) return lest.svar;
  const d = lest.data;
  const db = env.DB;
  const rad = (await hentUtringing(db, typeof d.utringing_id === 'string' ? d.utringing_id : '')) || (await hentUtringingSamtale(db, typeof d.samtale_id === 'string' ? d.samtale_id.slice(0, 120) : ''));
  if (!rad) return feil(404, 'finnes_ikke', 'Vi fant ikke samtalen.');
  const r = lesResultatInn(d);
  const felt = { resultat: r.resultat, onsker: r.onsker, notat: r.notat, epost: r.epost };
  if (!rad.samtale_id && typeof d.samtale_id === 'string' && d.samtale_id) felt.samtale_id = d.samtale_id.slice(0, 120);
  await setningOppdaterUtringing(db, rad.id, felt, na).run();
  return ok({ melding: MELDING[r.onsker] || MELDING.ingen });
}

export function onRequestPost(context) {
  return taImotResultat(context);
}

export function onRequest() {
  return feil(405, 'feil_metode', 'Bruk POST.');
}
