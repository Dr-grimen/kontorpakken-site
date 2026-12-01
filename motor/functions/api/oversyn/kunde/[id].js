// POST /api/oversyn/kunde/{id} { status?, instruks?, kiNummer?, notat?, sendIgjen? }
//   status 'aktiv' med instruks (hvordan KI-ansatten brukes, valgfritt kiNummer for Ringeren): kunden får «klar»-e-posten.
//   sendIgjen 'velkomst': velkomst-e-posten (med oppsett-lenken) sendes på nytt.
import { ok, feil, lesJson, sammeOpphav } from '../../../../kjerne/svar.js';
import { krevAdmin } from '../../../../kjerne/okt.js';
import { iso } from '../../../../kjerne/lager.js';
import { hentKunde, kundeUt, KUNDE_STATUSAR } from '../../../../kjerne/kunde.js';
import { normaliserNummer } from '../../../../kjerne/telefon.js';
import { sendEpost, erEpostadresse } from '../../../../kjerne/epost.js';
import { klarEpost, velkomstEpost, trygtOpphav } from '../../../../kjerne/epostmalar.js';
import { pakke, harRinger, harEpost } from '../../../../kjerne/pakker.js';
import { sorgForRingerAgent } from '../../../../kjerne/ringer.js';
import { nyEpostKode, epostAdresse } from '../../../../kjerne/epostsvar.js';

export async function endreKunde({ request, env, params }, { na = Date.now(), fetch } = {}) {
  if (!sammeOpphav(request)) return feil(403, 'feil_opphav', 'Endringen må gjøres fra oversynet.');
  const stopp = await krevAdmin(env, request, na);
  if (stopp) return stopp;
  const kunde = await hentKunde(env.DB, params?.id);
  if (!kunde) return feil(404, 'ukjent_kunde', 'Vi fant ikke kunden.');
  const lest = await lesJson(request, 8000);
  if (!lest.ok) return lest.svar;
  const d = lest.data;
  const felt = {};
  const valg = fetch ? { fetch } : {};
  let sendt = null;

  if (d.status !== undefined) {
    if (!KUNDE_STATUSAR.includes(d.status)) return feil(400, 'ugyldig', 'Ukjent status.', { felt: { status: 'Velg en gyldig status.' } });
    felt.status = d.status;
  }
  if (typeof d.notat === 'string') felt.notat = d.notat.replace(/\s+/g, ' ').trim().slice(0, 500);

  const instruks = typeof d.instruks === 'string' ? d.instruks.replace(/\r\n?/g, '\n').trim().slice(0, 3000) : '';
  let adresse = '';
  if (d.status === 'aktiv') {
    // E-postsvareren: kunden får en fast adresse første gang. Ringeren: agenten lages hos ElevenLabs første gang.
    if (harEpost(kunde.pakke) && !kunde.epost_kode) {
      kunde.epost_kode = nyEpostKode();
      felt.epost_kode = kunde.epost_kode;
    }
    if (harEpost(kunde.pakke)) adresse = epostAdresse(env, kunde);
    if (harRinger(kunde.pakke) && !kunde.agent_id) {
      try {
        await sorgForRingerAgent(env, env.DB, kunde, { ...valg, naMs: na });
      } catch (e) {
        return feil(502, 'elevenlabs', `Fikk ikke laget Ringeren hos ElevenLabs: ${String(e?.message || e).slice(0, 120)}`);
      }
    }
  }
  if (d.status === 'aktiv' && instruks) {
    let visning = '';
    if (typeof d.kiNummer === 'string' && d.kiNummer.trim()) {
      const nummer = normaliserNummer(d.kiNummer);
      if (!nummer.ok) return feil(400, 'ugyldig', nummer.feil, { felt: { kiNummer: nummer.feil } });
      visning = nummer.visning;
    }
    if (erEpostadresse(kunde.epost)) {
      const e = klarEpost({ firma: kunde.firma, kontakt: kunde.kontakt, pakkeNavn: pakke(kunde.pakke)?.navn || '', instruks, kiNummer: visning, epostAdresse: adresse });
      sendt = await sendEpost(env, { til: kunde.epost, emne: e.emne, tekst: e.tekst, html: e.html, kundeId: kunde.id, naMs: na }, valg);
    }
  } else if (d.status === 'aktiv' && d.kiNummer !== undefined && !instruks) {
    return feil(400, 'ugyldig', 'Skriv hvordan KI-ansatten brukes (instruks) før du sender «klar»-e-posten.', { felt: { instruks: 'Skriv hvordan KI-ansatten brukes.' } });
  }
  if (d.sendIgjen === 'velkomst') {
    if (!erEpostadresse(kunde.epost)) return feil(409, 'mangler_epost', 'Kunden har ingen e-postadresse.');
    const p = pakke(kunde.pakke);
    const e = velkomstEpost({ firma: kunde.firma, kontakt: kunde.kontakt, pakkeNavn: p?.navn || '', prisKr: p?.prisKr || 0, oppsettLenke: `${trygtOpphav(env?.NETTSIDE)}/oppsett.html?kode=${kunde.kode}` });
    sendt = await sendEpost(env, { til: kunde.epost, emne: e.emne, tekst: e.tekst, html: e.html, kundeId: kunde.id, naMs: na }, valg);
  }
  const navn = Object.keys(felt);
  if (navn.length) await env.DB.prepare(`UPDATE kunde SET ${navn.map((k) => `${k} = ?`).join(', ')}, oppdatert = ? WHERE id = ?`).bind(...navn.map((k) => felt[k]), iso(na), kunde.id).run();
  return ok({ kunde: kundeUt(await hentKunde(env.DB, kunde.id), env), sendt });
}

export function onRequestPost(context) {
  return endreKunde(context);
}

export function onRequest() {
  return feil(405, 'feil_metode', 'Bruk POST.');
}
