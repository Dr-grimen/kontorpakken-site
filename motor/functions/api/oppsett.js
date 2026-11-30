// /api/oppsett – oppsettskjemaet på dataindokalo.site/oppsett.html. Kunden kommer dit med koden fra velkomst-e-posten.
//   GET  ?kode=…   -> det vi vet om kunden og oppsettet (til å fylle ut skjemaet)
//   POST { kode, kontakt, jobb, om, apningstider, beskjedTil, telefon, adresse, annet }
// Kallene kommer fra et annet nettsted (NETTSIDE), så svarene har CORS-hoder bare for det opphavet.
import { ok, feil, lesJson } from '../../kjerne/svar.js';
import { iso } from '../../kjerne/lager.js';
import { normaliserNummer } from '../../kjerne/telefon.js';
import { erEpostadresse, sendEpost } from '../../kjerne/epost.js';
import { oppsettMottattEpost, varselEpost, trygtOpphav } from '../../kjerne/epostmalar.js';
import { pakke } from '../../kjerne/pakker.js';

export const MAKS = Object.freeze({ kontakt: 80, jobb: 2000, om: 2000, apningstider: 500, adresse: 200, annet: 1000 });
const KODE = /^[a-z0-9]{16,40}$/;

function medCors(svar, env, request) {
  const nettside = trygtOpphav(env?.NETTSIDE);
  const opphav = request.headers.get('Origin') || '';
  const hoder = new Headers(svar.headers);
  if (opphav === nettside) {
    hoder.set('Access-Control-Allow-Origin', nettside);
    hoder.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    hoder.set('Access-Control-Allow-Headers', 'Content-Type');
    hoder.set('Access-Control-Max-Age', '600');
  }
  hoder.set('Vary', 'Origin');
  return new Response(svar.body, { status: svar.status, headers: hoder });
}

function opphavOk(env, request) {
  const opphav = request.headers.get('Origin');
  return !opphav || opphav === trygtOpphav(env?.NETTSIDE);
}

const linje = (v, maks) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, maks) : '');
const tekst = (v, maks) => (typeof v === 'string' ? v.replace(/\r\n?/g, '\n').replace(/[ \t]+/g, ' ').trim().slice(0, maks) : '');

// -> { ok: true, verdier } eller { ok: false, felt }
export function lesOppsettInn(data = {}) {
  const felt = {};
  const verdier = {
    kontakt: linje(data?.kontakt, MAKS.kontakt),
    jobb: tekst(data?.jobb, MAKS.jobb),
    om: tekst(data?.om, MAKS.om),
    apningstider: tekst(data?.apningstider, MAKS.apningstider),
    beskjedTil: linje(data?.beskjedTil, 254).toLowerCase(),
    telefon: '',
    adresse: linje(data?.adresse, MAKS.adresse),
    annet: tekst(data?.annet, MAKS.annet),
  };
  if (!verdier.jobb) felt.jobb = 'Fortell hva KI-ansatten skal gjøre for dere.';
  if (!verdier.om) felt.om = 'Fortell kort om bedriften.';
  if (!erEpostadresse(verdier.beskjedTil)) felt.beskjedTil = 'Skriv e-postadressen som skal få resultatene.';
  const raaTelefon = typeof data?.telefon === 'string' ? data.telefon.trim() : '';
  if (raaTelefon) {
    const nummer = normaliserNummer(raaTelefon);
    if (!nummer.ok) felt.telefon = nummer.feil;
    else verdier.telefon = nummer.e164;
  }
  return Object.keys(felt).length ? { ok: false, felt } : { ok: true, verdier };
}

async function hentKundeKode(db, kode) {
  if (!KODE.test(kode)) return null;
  return db.prepare('SELECT * FROM kunde WHERE kode = ?').bind(kode).first();
}

function kundeUt(k) {
  let oppsett = null;
  try {
    oppsett = k.oppsett ? JSON.parse(k.oppsett) : null;
  } catch {
    oppsett = null;
  }
  return { firma: k.firma, kontakt: k.kontakt, pakke: pakke(k.pakke)?.navn || k.pakke, status: k.status, oppsett };
}

export async function hentOppsett({ request, env }) {
  if (!opphavOk(env, request)) return medCors(feil(403, 'feil_opphav', 'Skjemaet må brukes fra nettsiden vår.'), env, request);
  let kode = '';
  try {
    kode = new URL(request.url).searchParams.get('kode') || '';
  } catch {
    kode = '';
  }
  const kunde = await hentKundeKode(env.DB, kode);
  if (!kunde) return medCors(feil(404, 'ukjent_kode', 'Vi fant ingen bestilling med denne lenken. Sjekk at hele lenken fra e-posten ble med.'), env, request);
  return medCors(ok({ kunde: kundeUt(kunde) }), env, request);
}

export async function sendOppsett({ request, env }, { na = Date.now(), fetch } = {}) {
  if (!opphavOk(env, request)) return medCors(feil(403, 'feil_opphav', 'Skjemaet må brukes fra nettsiden vår.'), env, request);
  const lest = await lesJson(request, 16_000);
  if (!lest.ok) return medCors(lest.svar, env, request);
  const kode = typeof lest.data.kode === 'string' ? lest.data.kode.trim() : '';
  const kunde = await hentKundeKode(env.DB, kode);
  if (!kunde) return medCors(feil(404, 'ukjent_kode', 'Vi fant ingen bestilling med denne lenken. Sjekk at hele lenken fra e-posten ble med.'), env, request);
  if (kunde.status === 'stoppet') return medCors(feil(410, 'avsluttet', 'Abonnementet er avsluttet. Bestill på nytt om dere vil starte igjen.'), env, request);
  const inn = lesOppsettInn(lest.data);
  if (!inn.ok) return medCors(feil(400, 'ugyldig', 'Noen felt mangler eller er feil.', { felt: inn.felt }), env, request);

  const forsteGang = !kunde.oppsett_mottatt;
  const felt = { oppsett: JSON.stringify(inn.verdier), oppsett_mottatt: iso(na) };
  if (inn.verdier.kontakt) felt.kontakt = inn.verdier.kontakt;
  if (kunde.status === 'ny') felt.status = 'oppsett_mottatt';
  const navn = Object.keys(felt);
  await env.DB.prepare(`UPDATE kunde SET ${navn.map((k) => `${k} = ?`).join(', ')}, oppdatert = ? WHERE id = ?`).bind(...navn.map((k) => felt[k]), iso(na), kunde.id).run();

  const valg = fetch ? { fetch } : {};
  if (forsteGang && erEpostadresse(kunde.epost)) {
    const e = oppsettMottattEpost({ firma: kunde.firma, kontakt: felt.kontakt || kunde.kontakt });
    await sendEpost(env, { til: kunde.epost, emne: e.emne, tekst: e.tekst, html: e.html, kundeId: kunde.id, naMs: na }, valg);
  }
  const til = typeof env?.VARSEL_EPOST === 'string' ? env.VARSEL_EPOST.trim() : '';
  if (erEpostadresse(til)) {
    const v = varselEpost({
      emne: `${forsteGang ? 'Oppsett mottatt' : 'Oppsett endret'}: ${kunde.firma || kunde.epost}`,
      linjer: [['Bedrift', kunde.firma], ['Kontakt', felt.kontakt || kunde.kontakt], ['Jobben', inn.verdier.jobb], ['Om bedriften', inn.verdier.om], ['Resultater til', inn.verdier.beskjedTil], ['Telefon', inn.verdier.telefon]],
    });
    await sendEpost(env, { til, emne: v.emne, tekst: v.tekst, html: v.html, kundeId: kunde.id, naMs: na }, valg);
  }
  return medCors(ok({ status: felt.status || kunde.status, forsteGang }), env, request);
}

export function onRequestOptions({ request, env }) {
  return medCors(new Response(null, { status: 204 }), env, request);
}

export function onRequestGet(context) {
  return hentOppsett(context);
}

export function onRequestPost(context) {
  return sendOppsett(context);
}

export function onRequest() {
  return feil(405, 'feil_metode', 'Bruk GET eller POST.');
}
