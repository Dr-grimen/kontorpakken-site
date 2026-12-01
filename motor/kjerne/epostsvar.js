// E-postsvareren: kunden videresender en e-post til sin adresse svar-<kode>@svar.dataindokalo.site. Brevo tar imot
// (MX) og kaller /api/kall/epost-inn. Vi skriver et utkast til svar med Cloudflare Workers AI ut fra oppsettet, og
// sender utkastet til kunden (beskjedTil). Kunden ser over og sender selv. Vi svarer aldri avsenderen direkte.
import { iso, nyId, nyKode, omDager, tekst as enLinje } from './lager.js';
import { lesOppsettJson } from './kunde.js';
import { erEpostadresse } from './epost.js';

export const MODELL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
export const MAKS_INN = 6000;
export const MAKS_UTKAST = 2500;
export const SLETTES_DAGER = 30;
export const STANDARD_DOMENE = 'svar.dataindokalo.site';

export function innDomene(env = {}) {
  const d = typeof env?.EPOST_INN_DOMENE === 'string' ? env.EPOST_INN_DOMENE.trim().toLowerCase() : '';
  return /^[a-z0-9.-]+\.[a-z]{2,}$/.test(d) ? d : STANDARD_DOMENE;
}

export function nyEpostKode() {
  return nyKode(10);
}

export function epostAdresse(env, kunde) {
  const kode = typeof kunde?.epost_kode === 'string' ? kunde.epost_kode : '';
  return kode ? `svar-${kode}@${innDomene(env)}` : '';
}

// Fra Brevo sitt inbound-kall: ett element i items[]. -> { til: [adresser], fra, fraNavn, emne, tekst }
export function lesInnkommende(item = {}) {
  const adresser = [];
  for (const m of Array.isArray(item.To) ? item.To : []) if (typeof m?.Address === 'string') adresser.push(m.Address.trim().toLowerCase());
  for (const r of Array.isArray(item.Recipients) ? item.Recipients : []) if (typeof r === 'string') adresser.push(r.trim().toLowerCase());
  const raa = typeof item.ExtractedMarkdownMessage === 'string' && item.ExtractedMarkdownMessage.trim() ? item.ExtractedMarkdownMessage : typeof item.RawTextBody === 'string' ? item.RawTextBody : '';
  return {
    til: [...new Set(adresser.filter(erEpostadresse))],
    fra: typeof item.From?.Address === 'string' ? item.From.Address.trim().toLowerCase().slice(0, 254) : '',
    fraNavn: enLinje(item.From?.Name, 80),
    emne: enLinje(item.Subject, 150),
    tekst: raa.replace(/\r\n?/g, '\n').trim().slice(0, MAKS_INN),
  };
}

// Kunden som eier adressen, eller null.
export async function hentKundeForAdresse(env, db, adresser) {
  const domene = innDomene(env);
  for (const a of adresser) {
    const m = new RegExp(`^svar-([a-z0-9]{6,40})@${domene.replace(/\./g, '\\.')}$`).exec(a);
    if (!m) continue;
    const k = await db.prepare('SELECT * FROM kunde WHERE epost_kode = ?').bind(m[1]).first();
    if (k) return k;
  }
  return null;
}

export function byggMeldinger(kunde, inn) {
  const o = lesOppsettJson(kunde?.oppsett) || {};
  const firma = enLinje(kunde?.firma, 80) || 'bedriften';
  const system = [
    `Du er E-postsvareren til ${firma}, en KI-ansatt. Du skriver et UTKAST til svar på en e-post bedriften har fått. En ansatt leser utkastet og sender det selv, så skriv ferdig tekst de kan sende rett.`,
    '',
    `OM ${firma.toUpperCase()}`,
    (o.om || '(ingen opplysninger)').toString().slice(0, 2000),
    o.apningstider ? `Åpningstider: ${String(o.apningstider).slice(0, 300)}` : '',
    o.jobb ? `Det bedriften vil at du skal gjøre: ${String(o.jobb).slice(0, 1000)}` : '',
    o.annet ? `Annet: ${String(o.annet).slice(0, 800)}` : '',
    '',
    'REGLER',
    '- Svar på norsk bokmål, kort og høflig. Bruk bare opplysningene over. Vet du ikke, skriv at dere kommer tilbake til det.',
    '- Lov ingenting, bekreft ingen avtale, tid, pris eller rabatt som ikke står i opplysningene. Skriv heller «vi bekrefter så snart vi har sjekket».',
    '- Ingen emojier, ingen lister om det ikke trengs. Ikke skriv emnelinje. Ikke skriv at du er en KI, det er den ansatte som sender.',
    `- Avslutt med «Vennlig hilsen» og ${firma}.`,
    '- Er e-posten søppelpost eller ikke noe å svare på, skriv bare: INGEN SVAR NØDVENDIG, og én setning om hvorfor.',
  ].filter((l) => l !== '').join('\n');
  const bruker = `E-post fra ${inn.fraNavn ? `${inn.fraNavn} <${inn.fra}>` : inn.fra || 'ukjent avsender'}\nEmne: ${inn.emne || '(uten emne)'}\n\n${inn.tekst || '(tom e-post)'}`;
  return [{ role: 'system', content: system }, { role: 'user', content: bruker }];
}

// -> utkastet som tekst. Kaster når KI-en mangler eller svarer tomt.
export async function lagUtkast(env, kunde, inn) {
  const ai = env?.AI;
  if (!ai || typeof ai.run !== 'function') throw new Error('Workers AI (AI) mangler i miljøet.');
  const ut = await ai.run(MODELL, { messages: byggMeldinger(kunde, inn), max_tokens: 700, temperature: 0.3 });
  const tekst = typeof ut === 'string' ? ut : typeof ut?.response === 'string' ? ut.response : '';
  const rent = tekst.replace(/\r\n?/g, '\n').trim().slice(0, MAKS_UTKAST);
  if (!rent) throw new Error('KI-en svarte tomt.');
  return rent;
}

export async function lagreEpostsvar(db, { kundeId, inn, utkast = '', status = 'utkast_sendt', feil = '', naMs = Date.now() }) {
  const id = nyId();
  await db
    .prepare('INSERT INTO epostsvar (id, kunde_id, mottatt, fra, fra_navn, emne, tekst, utkast, status, feil, slettes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(id, kundeId, iso(naMs), inn.fra, inn.fraNavn, inn.emne, inn.tekst.slice(0, 4000), utkast, status, feil.slice(0, 120), omDager(naMs, SLETTES_DAGER))
    .run();
  return id;
}

export async function alleEpostsvar(db, maks = 50) {
  const { results } = await db.prepare('SELECT e.id, e.kunde_id, e.mottatt, e.fra, e.fra_navn, e.emne, e.status, e.feil, k.firma AS firma FROM epostsvar e LEFT JOIN kunde k ON k.id = e.kunde_id ORDER BY e.mottatt DESC LIMIT ?').bind(maks).all();
  return results.map((r) => ({ id: r.id, kundeId: r.kunde_id, firma: r.firma ?? '', mottatt: r.mottatt, fra: r.fra, fraNavn: r.fra_navn, emne: r.emne, status: r.status, feil: r.feil ?? '' }));
}

export async function slettGamleEpostsvar(db, naMs = Date.now()) {
  await db.prepare('DELETE FROM epostsvar WHERE slettes <= ?').bind(iso(naMs)).run();
}
