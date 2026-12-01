// POST /api/kall/epost-inn?n=<KALL_NOKKEL> – Brevo sender innkommende e-post (inbound parsing) hit. For hver e-post:
// finn kunden på adressen svar-<kode>@…, lag et utkast med Workers AI, send utkastet til kunden. Svarer alltid 200 til
// Brevo (ellers sender Brevo på nytt); feil lagres i epostsvar med status «feil».
import { ok, feil } from '../../../kjerne/svar.js';
import { likTekst } from '../../../kjerne/okt.js';
import { harEpost } from '../../../kjerne/pakker.js';
import { lesOppsettJson } from '../../../kjerne/kunde.js';
import { lesInnkommende, hentKundeForAdresse, lagUtkast, lagreEpostsvar } from '../../../kjerne/epostsvar.js';
import { sendEpost, erEpostadresse } from '../../../kjerne/epost.js';
import { utkastEpost } from '../../../kjerne/epostmalar.js';

export const MAKS_KROPP = 1_000_000;

function nokkelOk(request, env) {
  const ventet = typeof env?.KALL_NOKKEL === 'string' ? env.KALL_NOKKEL.trim() : '';
  if (!ventet) return false;
  let gitt = '';
  try {
    gitt = new URL(request.url).searchParams.get('n') || '';
  } catch {
    gitt = '';
  }
  return likTekst(gitt, ventet);
}

export async function taImotEpost({ request, env }, { na = Date.now(), fetch } = {}) {
  if (!nokkelOk(request, env)) return feil(401, 'ingen_tilgang', 'Nøkkelen mangler eller stemmer ikke.');
  if (Number(request.headers.get('Content-Length') || 0) > MAKS_KROPP) return feil(413, 'for_stor', 'For stor melding.');
  let data;
  try {
    data = JSON.parse(await request.text());
  } catch {
    return feil(400, 'ugyldig_json', 'Vi klarte ikke å lese meldingen.');
  }
  const items = Array.isArray(data?.items) ? data.items.slice(0, 20) : [];
  const db = env.DB;
  const valg = fetch ? { fetch } : {};
  const ut = [];
  for (const item of items) {
    const inn = lesInnkommende(item);
    const kunde = await hentKundeForAdresse(env, db, inn.til);
    if (!kunde) {
      ut.push({ fra: inn.fra, handling: 'ukjent_adresse' });
      continue;
    }
    if (!harEpost(kunde.pakke) || !['aktiv', 'oppsett_mottatt'].includes(kunde.status)) {
      await lagreEpostsvar(db, { kundeId: kunde.id, inn, status: 'feil', feil: kunde.status === 'stoppet' ? 'stoppet' : 'ikke_klar', naMs: na });
      ut.push({ fra: inn.fra, handling: 'ikke_klar' });
      continue;
    }
    const til = lesOppsettJson(kunde.oppsett)?.beskjedTil || kunde.epost;
    let utkast = '';
    try {
      utkast = await lagUtkast(env, kunde, inn);
    } catch (e) {
      await lagreEpostsvar(db, { kundeId: kunde.id, inn, status: 'feil', feil: `ki: ${String(e?.message || e).slice(0, 80)}`, naMs: na });
      ut.push({ fra: inn.fra, handling: 'ki_feil' });
      continue;
    }
    if (erEpostadresse(til)) {
      const e = utkastEpost({ firma: kunde.firma, fra: inn.fra, fraNavn: inn.fraNavn, emne: inn.emne, utkast, original: inn.tekst });
      await sendEpost(env, { til, emne: e.emne, tekst: e.tekst, html: e.html, kundeId: kunde.id, naMs: na }, valg);
    }
    await lagreEpostsvar(db, { kundeId: kunde.id, inn, utkast, naMs: na });
    ut.push({ fra: inn.fra, handling: 'utkast_sendt' });
  }
  return ok({ behandlet: ut });
}

export function onRequestPost(context) {
  return taImotEpost(context);
}

export function onRequest() {
  return feil(405, 'feil_metode', 'Bruk POST.');
}
