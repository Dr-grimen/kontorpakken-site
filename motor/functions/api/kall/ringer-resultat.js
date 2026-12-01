// POST /api/kall/ringer-resultat – verktøyet kontorpakken_ringer_resultat: kundens Ringer sender utfallet før den legger
// på. Bearer KALL_NOKKEL. Kropp: { ringing_id, samtale_id, resultat, notat }. Kunden får e-post med utfallet med en gang.
import { ok, feil, lesJson } from '../../../kjerne/svar.js';
import { harNokkel } from './utringing-resultat.js';
import { iso } from '../../../kjerne/lager.js';
import { hentKunde, lesOppsettJson } from '../../../kjerne/kunde.js';
import { hentRinging, hentRingingSamtale, lesRingerResultatInn, setningOppdaterRinging, RESULTAT_TEKST } from '../../../kjerne/ringer.js';
import { sendEpost, erEpostadresse } from '../../../kjerne/epost.js';
import { ringingUtfallEpost } from '../../../kjerne/epostmalar.js';
import { normaliserNummer } from '../../../kjerne/telefon.js';

export async function taImotRingerResultat({ request, env }, { na = Date.now(), fetch } = {}) {
  if (!harNokkel(request, env)) return feil(401, 'ingen_tilgang', 'Nøkkelen mangler eller stemmer ikke.');
  const lest = await lesJson(request, 8000);
  if (!lest.ok) return lest.svar;
  const d = lest.data;
  const db = env.DB;
  const rad = (await hentRinging(db, typeof d.ringing_id === 'string' ? d.ringing_id : '')) || (await hentRingingSamtale(db, typeof d.samtale_id === 'string' ? d.samtale_id.slice(0, 120) : ''));
  if (!rad) return feil(404, 'finnes_ikke', 'Vi fant ikke samtalen.');
  const r = lesRingerResultatInn(d);
  const felt = { resultat: r.resultat, notat: r.notat };
  if (!rad.samtale_id && typeof d.samtale_id === 'string' && d.samtale_id) felt.samtale_id = d.samtale_id.slice(0, 120);
  const kunde = await hentKunde(db, rad.kunde_id);
  const til = lesOppsettJson(kunde?.oppsett)?.beskjedTil || kunde?.epost || '';
  if (kunde && erEpostadresse(til) && !rad.epost_sendt) {
    const nummer = normaliserNummer(rad.til);
    const e = ringingUtfallEpost({ firma: kunde.firma, navn: rad.navn, telefon: nummer.ok ? nummer.visning : rad.til, grunn: rad.grunn, resultatTekst: RESULTAT_TEKST[r.resultat] || r.resultat, notat: r.notat, varighetSek: Number(rad.varighet_sek) || 0 });
    await sendEpost(env, { til, emne: e.emne, tekst: e.tekst, html: e.html, kundeId: kunde.id, naMs: na }, fetch ? { fetch } : {});
    felt.epost_sendt = iso(na);
  }
  await setningOppdaterRinging(db, rad.id, felt, na).run();
  return ok({ melding: 'Utfallet er notert og sendt til bedriften. Takk for tiden og avslutt.' });
}

export function onRequestPost(context) {
  return taImotRingerResultat(context);
}

export function onRequest() {
  return feil(405, 'feil_metode', 'Bruk POST.');
}
