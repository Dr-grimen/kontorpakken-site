// All e-post går gjennom sendEpost: meldingen legges først i utboks (tabellen i skjema.sql), så prøver vi å sende den
// med Brevo (POST https://api.brevo.com/v3/smtp/email, hodet api-key). Går det, blir raden «sendt»; går det ikke, blir
// den «feil» med en kort grunn, og Sondre kan sende på nytt fra oversynet. Står EPOST_SEND_DISABLED på «ja», blir alt
// liggende som «venter». Nøkkelen står bare i hodet api-key og kommer aldri i utboks, i svar eller i en feilmelding.
import { iso, omDager, nyId, tekst as enLinje } from './lager.js';

export const BREVO_API = 'https://api.brevo.com/v3/smtp/email';
export const TIDSAVBRUDD_MS = 10_000;
export const SLETTES_DAGER = 30;
export const MAKS_EMNE = 150;
export const MAKS_LISTE = 60;

export function erEpostadresse(verdi) {
  return typeof verdi === 'string' && verdi.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(verdi);
}

export function sendingPa(env) {
  return env?.EPOST_SEND_DISABLED === 'nei';
}

// Brevo sin feilkode ({ code, message }) når den ser trygg ut. Meldingen leses ikke.
async function brevoKode(svar) {
  try {
    const data = await svar.json();
    const kode = typeof data?.code === 'string' ? data.code : '';
    return /^[a-z_]{1,40}$/.test(kode) ? kode : '';
  } catch {
    return '';
  }
}

// Sender én melding med Brevo. -> { sendt: true } eller { sendt: false, feil }
export async function sendMedBrevo(env, { til, emne, tekst, html = '' }, { fetch: hent = globalThis.fetch } = {}) {
  const nokkel = typeof env?.BREVO_API_KEY === 'string' ? env.BREVO_API_KEY.trim() : '';
  const fra = typeof env?.EPOST_FRA === 'string' ? env.EPOST_FRA.trim() : '';
  const fraNavn = enLinje(env?.EPOST_NAMN, 60) || 'Kontorpakken';
  if (!erEpostadresse(til)) return { sendt: false, feil: 'ingen_adresse' };
  if (!nokkel) return { sendt: false, feil: 'mangler_nokkel' };
  if (!erEpostadresse(fra)) return { sendt: false, feil: 'mangler_avsender' };
  const kropp = {
    sender: { name: fraNavn, email: fra },
    to: [{ email: til, contactPixelTrackingConsent: false }],
    subject: emne,
    textContent: tekst,
  };
  if (typeof html === 'string' && html.trim()) kropp.htmlContent = html;
  let svar;
  try {
    svar = await hent(BREVO_API, {
      method: 'POST',
      headers: { 'api-key': nokkel, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(kropp),
      signal: AbortSignal.timeout(TIDSAVBRUDD_MS),
    });
  } catch (e) {
    const tid = e?.name === 'TimeoutError' || e?.name === 'AbortError';
    return { sendt: false, feil: tid ? 'tidsavbrudd' : 'ingen_kontakt' };
  }
  if (!svar.ok) {
    const kode = await brevoKode(svar);
    return { sendt: false, feil: `brevo_${svar.status}${kode ? `_${kode}` : ''}` };
  }
  return { sendt: true };
}

async function forsokSending(env, db, rad, naMs, valg) {
  if (!sendingPa(env)) return { id: rad.id, sendt: false, status: 'venter', feil: 'sending_av' };
  const r = await sendMedBrevo(env, rad, valg);
  if (r.sendt) {
    await db.prepare("UPDATE utboks SET status = 'sendt', sendt = ?, feil = '' WHERE id = ?").bind(iso(naMs), rad.id).run();
    return { id: rad.id, sendt: true, status: 'sendt' };
  }
  await db.prepare("UPDATE utboks SET status = 'feil', feil = ? WHERE id = ?").bind(r.feil, rad.id).run();
  return { id: rad.id, sendt: false, status: 'feil', feil: r.feil };
}

// Felles inngang: sendEpost(env, { til, emne, tekst, html, kundeId }). -> { id, sendt, status, feil? }
export async function sendEpost(env, { til, emne, tekst, html = '', kundeId = '', naMs = Date.now() } = {}, valg = {}) {
  const db = env?.DB;
  if (!db) throw new Error('Databasen (DB) mangler i miljøet.');
  const rad = {
    id: nyId(),
    til: enLinje(til, 254),
    emne: enLinje(emne, MAKS_EMNE),
    tekst: String(tekst ?? ''),
    html: String(html ?? ''),
  };
  if (!rad.emne || !rad.tekst.trim()) throw new TypeError('E-posten mangler emne eller tekst.');
  await db
    .prepare('INSERT INTO utboks (id, opprettet, til, emne, tekst, html, status, kunde_id, slettes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(rad.id, iso(naMs), rad.til, rad.emne, rad.tekst, rad.html, 'venter', String(kundeId ?? ''), omDager(naMs, SLETTES_DAGER))
    .run();
  return forsokSending(env, db, rad, naMs, valg);
}

// Sender en rad i utboksen på nytt (etter feil, eller når sending var slått av). -> som sendEpost, eller { feil: 'finnes_ikke' | 'alt_sendt' }
export async function sendIgjen(env, id, { naMs = Date.now(), ...valg } = {}) {
  const db = env.DB;
  const rad = await db.prepare('SELECT id, til, emne, tekst, html, status FROM utboks WHERE id = ?').bind(String(id ?? '')).first();
  if (!rad) return { id: '', sendt: false, status: '', feil: 'finnes_ikke' };
  if (rad.status === 'sendt') return { id: rad.id, sendt: false, status: 'sendt', feil: 'alt_sendt' };
  return forsokSending(env, db, rad, naMs, valg);
}

export async function utboksListe(db, grense = MAKS_LISTE) {
  const { results } = await db
    .prepare('SELECT id, opprettet, til, emne, status, feil, sendt, kunde_id FROM utboks ORDER BY opprettet DESC LIMIT ?')
    .bind(grense)
    .all();
  return results.map(utboksUt);
}

export function utboksUt(r) {
  return {
    id: r.id, opprettet: r.opprettet, til: r.til, emne: r.emne, status: r.status, feil: r.feil ?? '', sendt: r.sendt ?? '', kundeId: r.kunde_id ?? '',
  };
}
