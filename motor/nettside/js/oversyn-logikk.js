// Ren logikk for oversynet (uten DOM), så den kan testes med node --test.
const utTekst = (v) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '');

export function feilFra(status, data) {
  const f = data && data.ok === false && data.feil && typeof data.feil === 'object' ? data.feil : null;
  if (f && typeof f.melding === 'string') return { kode: f.kode || '', melding: f.melding, felt: f.felt || null };
  if (status === 401) return { kode: 'ikke_innlogget', melding: 'Du er ikke logget inn lenger. Logg inn igjen.', felt: null };
  if (status === 0) return { kode: 'ingen_kontakt', melding: 'Fikk ikke kontakt med motoren. Sjekk nettet og prøv igjen.', felt: null };
  return { kode: 'ukjent', melding: `Noe gikk galt (${status}). Prøv igjen.`, felt: null };
}

// -> { slag: 'inn' | 'passord' | 'annet', tekst }
export function innloggingsFeil(status, data, ventSek = 0) {
  if (status === 200 && data?.ok === true) return { slag: 'inn', tekst: '' };
  if (status === 401) return { slag: 'passord', tekst: 'Feil passord.' };
  if (status === 429) return { slag: 'annet', tekst: `For mange forsøk. Vent ${ventSek || data?.feil?.ventSek || 60} sekunder og prøv igjen.` };
  if (status === 503) return { slag: 'annet', tekst: 'Oversynet har ikke fått passord ennå. Kjør verktoy/passord.mjs og legg ut på nytt.' };
  return { slag: 'annet', tekst: feilFra(status, data).melding };
}

export function formaterTidspunkt(iso) {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '';
  return new Date(ms).toLocaleString('nb-NO', { timeZone: 'Europe/Oslo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
}

export const KUNDE_STATUS = Object.freeze({
  ny: 'Betalt, venter på oppsett',
  oppsett_mottatt: 'Oppsett mottatt, skal lages',
  aktiv: 'Klar (aktiv)',
  betaling_feilet: 'Betaling feilet',
  stoppet: 'Stoppet',
});

export function kundeStatusTekst(status) {
  return KUNDE_STATUS[status] || KUNDE_STATUS.ny;
}

export function kundeStatusKlasse(status) {
  if (status === 'aktiv') return 'merkelapp--ok';
  if (status === 'betaling_feilet' || status === 'stoppet') return 'merkelapp--feil';
  return 'merkelapp--varm';
}

export const OPPSETT_FELT = Object.freeze([
  ['jobb', 'Jobben KI-en skal gjøre'],
  ['om', 'Om bedriften'],
  ['apningstider', 'Åpningstider'],
  ['beskjedTil', 'Resultater til'],
  ['telefon', 'Telefon'],
  ['adresse', 'Adresse'],
  ['annet', 'Annet'],
]);

// Oppsettet som [etikett, verdi]-par, bare feltene som er fylt ut.
export function oppsettLinjer(oppsett) {
  if (!oppsett || typeof oppsett !== 'object') return [];
  return OPPSETT_FELT.map(([k, e]) => [e, typeof oppsett[k] === 'string' ? oppsett[k].trim() : '']).filter(([, v]) => v);
}

// Kroppen til POST /api/oversyn/kunde/{id} fra skjemaet i raden. instruks og kiNummer sendes bare når status er aktiv.
export function kundeKropp({ status, instruks, kiNummer, notat }) {
  const kropp = { status: utTekst(status), notat: utTekst(notat) };
  const i = typeof instruks === 'string' ? instruks.trim() : '';
  if (kropp.status === 'aktiv' && i) kropp.instruks = i;
  if (kropp.status === 'aktiv' && i && utTekst(kiNummer)) kropp.kiNummer = utTekst(kiNummer);
  return kropp;
}

export function utboksStatusTekst(r) {
  if (r?.status === 'sendt') return `Sendt ${formaterTidspunkt(r.sendt)}`.trim();
  if (r?.status === 'feil') return `Feil (${r.feil || 'ukjent'})`;
  return 'Venter (sending slått av)';
}

export function utboksKanSendes(r, epostPa) {
  return epostPa === true && r?.status !== 'sendt';
}

// ---------- Utringing ----------

export const UTRINGING_STATUS = Object.freeze({ planlagt: 'Ikke ringt', ringer: 'Ringer nå', ferdig: 'Ferdig', feil: 'Feilet' });
export const UTRINGING_RESULTAT = Object.freeze({
  interessert: 'Interessert', ikke_interessert: 'Ikke interessert', ring_tilbake: 'Ring tilbake', ikke_svar: 'Ingen svarte', ukjent: 'Ukjent',
});
export const UTRINGING_ONSKER = Object.freeze({ lenke: 'vil ha e-post med lenke', samtale: 'vil at Sondre ringer', ingen: '' });

export function utringingBryterTekst(pa) {
  return pa === true ? 'På' : 'Av';
}

export function utringingForklaring(pa, mangler = []) {
  if (pa !== true) {
    return 'Utringing er slått av (UTRINGING_PA = «nei» i wrangler.toml). Du kan legge bedrifter i lista, men ingen samtaler går ut før bryteren er «ja» og koden er lagt ut på nytt.';
  }
  const m = Array.isArray(mangler) ? mangler.filter((x) => typeof x === 'string' && x) : [];
  if (m.length) return `Bryteren er på, men oppsettet mangler: ${m.join(', ')}. Kjør verktoy/oppsett-elevenlabs.mjs og legg ut.`;
  return 'Bryteren er på. Trykk «Ring» ved en bedrift, så ringer Erik med en gang. Utfallet kommer i lista når samtalen er over.';
}

export function utringingRad(r) {
  const onsker = UTRINGING_ONSKER[r?.onsker] || '';
  const utfall = [UTRINGING_RESULTAT[r?.resultat] || '', onsker, utTekst(r?.epost), utTekst(r?.notat)].filter(Boolean).join(' · ');
  return {
    firma: utTekst(r?.firma) || 'Uten navn',
    kontakt: utTekst(r?.kontakt),
    telefon: utTekst(r?.til?.visning),
    status: UTRINGING_STATUS[r?.status] || UTRINGING_STATUS.planlagt,
    utfall,
    ringt: typeof r?.ringt === 'string' ? r.ringt : '',
  };
}

export function utringingKnappTekst(r) {
  if (r?.status === 'ringer') return 'Ringer …';
  if (r?.status === 'ferdig' || r?.status === 'feil') return 'Ring igjen';
  return 'Ring';
}

export function utringingKanRinge(pa, mangler, r) {
  const m = Array.isArray(mangler) ? mangler.filter(Boolean) : [];
  return pa === true && m.length === 0 && r?.status !== 'ringer';
}

export function utringingKropp(skjema) {
  return { telefon: utTekst(skjema?.telefon), firma: utTekst(skjema?.firma), kontakt: utTekst(skjema?.kontakt) };
}

export function utringingFeil(status, data) {
  if (status === 401) return 'Du er ikke logget inn i oversynet lenger. Logg inn igjen.';
  const f = feilFra(status, data);
  if (f.kode === 'ugyldig' && f.felt && Object.keys(f.felt).length) return Object.values(f.felt).join(' ');
  if (f.kode === 'mangler_oppsett' && Array.isArray(data?.feil?.mangler) && data.feil.mangler.length) return `${f.melding} Mangler: ${data.feil.mangler.join(', ')}.`;
  return f.melding;
}

export function utringingEpostKnapp(r) {
  return r?.epostSendt ? 'Send e-post igjen' : 'Send e-post med lenke';
}

// ---------- Ringeren for kundene ----------

export const RINGING_RESULTAT = Object.freeze({
  bekreftet: 'Bekreftet', avkreftet: 'Vil ikke / avlyst', ring_tilbake: 'Vil bli ringt tilbake', beskjed: 'La igjen beskjed', ikke_svar: 'Ingen svarte', ukjent: 'Ukjent',
});

export function ringingRad(r) {
  const utfall = [RINGING_RESULTAT[r?.resultat] || '', utTekst(r?.notat)].filter(Boolean).join(' · ');
  return {
    firma: utTekst(r?.firma) || 'Ukjent kunde',
    til: [utTekst(r?.navn), utTekst(r?.til?.visning)].filter(Boolean).join(' · '),
    grunn: utTekst(r?.grunn),
    status: UTRINGING_STATUS[r?.status] || UTRINGING_STATUS.planlagt,
    utfall: r?.epostSendt ? `${utfall} · e-post sendt` : utfall,
    ringt: typeof r?.ringt === 'string' ? r.ringt : '',
  };
}

export function ringingKropp(skjema) {
  return { kundeId: utTekst(skjema?.kundeId), telefon: utTekst(skjema?.telefon), navn: utTekst(skjema?.navn), grunn: utTekst(skjema?.grunn) };
}

// Kundene som kan velges for Ringeren: har Ringeren i pakken. Klar-status vises i teksten.
export function ringingKundevalg(kunder) {
  return (Array.isArray(kunder) ? kunder : [])
    .filter((k) => k?.pakke === 'ringer' || k?.pakke === 'begge')
    .map((k) => ({ id: k.id, tekst: `${k.firma || k.epost || 'Uten navn'}${k.status === 'aktiv' ? '' : ' (ikke klar ennå)'}` }));
}

export function epostsvarStatusTekst(r) {
  if (r?.status === 'utkast_sendt') return 'Utkast sendt';
  return `Feil (${r?.feil || 'ukjent'})`;
}
