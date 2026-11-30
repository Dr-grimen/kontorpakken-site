// E-postene Kontorpakken sender. Alle på bokmål, bygd med byggEpost -> { emne, tekst, html }. HTML-en er enkel og
// alt innhold fra brukere blir escapet. Ingen sporing, ingen bilder.
export const MERKE = 'Kontorpakken';
export const FIRMA = 'Indokalo AS';
export const ORGNR = '937 822 553';
export const ADRESSE = 'Nygardsvegen 36, 5419 Fitjar';
export const BUNNTEKST = `${MERKE} – ${FIRMA}, org.nr. ${ORGNR}, ${ADRESSE}`;
export const NETTSIDE_STANDARD = 'https://dataindokalo.site';

const MANEDER = ['januar', 'februar', 'mars', 'april', 'mai', 'juni', 'juli', 'august', 'september', 'oktober', 'november', 'desember'];

export function datoTekst(verdi) {
  const ms = typeof verdi === 'number' ? verdi : Date.parse(String(verdi ?? ''));
  if (!Number.isFinite(ms)) return '';
  const d = new Date(ms);
  return `${d.getUTCDate()}. ${MANEDER[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

export function escHtml(verdi) {
  return String(verdi ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

// 1190 -> '1 190' med vanlig mellomrom (toLocaleString gir et hardt mellomrom som ser rart ut i ren tekst).
export function krTekst(belop) {
  return `${Number(belop).toLocaleString('nb-NO').replace(/[\u00a0\u202f]/g, ' ')} kr`;
}

export function enLinje(verdi, maks = 120) {
  return typeof verdi === 'string' ? verdi.replace(/\s+/g, ' ').trim().slice(0, maks) : '';
}

export function trygtOpphav(opphav) {
  const o = typeof opphav === 'string' ? opphav.trim().replace(/\/+$/, '') : '';
  return /^https:\/\/[a-z0-9.-]+$/i.test(o) ? o : NETTSIDE_STANDARD;
}

function trygLenke(lenke) {
  return /^https:\/\/[^\s"'<>]+$/.test(String(lenke ?? '')) ? String(lenke) : '';
}

function hilsen(navn) {
  const n = enLinje(navn, 80);
  return n ? `Hei, ${n}!` : 'Hei!';
}

const STIL = Object.freeze({
  p: 'margin:0 0 16px;',
  knapp: 'display:inline-block;padding:10px 18px;background:#1f4e8c;color:#ffffff;text-decoration:none;border-radius:6px;font-weight:bold;',
  liten: 'color:#555555;font-size:13px;word-break:break-all;',
  kode: 'font-family:Menlo,Consolas,monospace;font-size:17px;font-weight:bold;letter-spacing:1px;',
  td: 'padding:2px 12px 2px 0;vertical-align:top;',
});

function blokkTekst(b) {
  if (typeof b === 'string') return b;
  if (b.lenke) return `${b.ledetekst}\n${b.lenke}`;
  if (b.punkter) return b.punkter.map((p) => `- ${p}`).join('\n');
  if (b.felt) return b.felt.map(([n, v]) => `${n}: ${v}`).join('\n');
  if (b.koder) return b.koder.map(([k, nar]) => `${k}   (${nar})`).join('\n');
  return '';
}

const medLinjeskift = (t) => escHtml(t).replace(/\n/g, '<br>');

function blokkHtml(b) {
  if (typeof b === 'string') return `<p style="${STIL.p}">${medLinjeskift(b)}</p>`;
  if (b.lenke) {
    return (
      `<p style="${STIL.p}">${medLinjeskift(b.ledetekst)}</p>` +
      `<p style="${STIL.p}"><a href="${escHtml(b.lenke)}" style="${STIL.knapp}">${escHtml(b.knapp)}</a></p>` +
      `<p style="${STIL.p}${STIL.liten}">Virker ikke knappen? Kopier adressen: ${escHtml(b.lenke)}</p>`
    );
  }
  if (b.punkter) return `<ul style="${STIL.p}padding-left:20px;">${b.punkter.map((p) => `<li>${medLinjeskift(p)}</li>`).join('')}</ul>`;
  if (b.felt) {
    const rader = b.felt.map(([n, v]) => `<tr><td style="${STIL.td}color:#555555;">${escHtml(n)}</td><td style="${STIL.td}">${medLinjeskift(v)}</td></tr>`);
    return `<table role="presentation" style="${STIL.p}border-collapse:collapse;">${rader.join('')}</table>`;
  }
  if (b.koder) return b.koder.map(([k, nar]) => `<p style="${STIL.p}"><span style="${STIL.kode}">${escHtml(k)}</span><br>${escHtml(nar)}</p>`).join('');
  return '';
}

// -> { emne, tekst, html }. grunn: én setning om hvorfor mottakeren får e-posten.
export function byggEpost({ emne, hei, blokker, grunn = '' }) {
  const rentEmne = enLinje(emne, 150);
  const deler = blokker.filter(Boolean);
  const tekst = [hei, '', deler.map(blokkTekst).join('\n\n'), '', 'Vennlig hilsen', `Sondre, ${MERKE}`, '', '--', ...(grunn ? [grunn] : []), BUNNTEKST].join('\n');
  const html = [
    '<!doctype html>',
    '<html lang="nb">',
    '<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${escHtml(rentEmne)}</title></head>`,
    '<body style="margin:0;padding:0;background:#ffffff;color:#1a1a1a;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.5;">',
    '<div style="max-width:560px;margin:0 auto;padding:24px 16px;">',
    `<p style="${STIL.p}">${escHtml(hei)}</p>`,
    ...deler.map(blokkHtml),
    `<p style="${STIL.p}">Vennlig hilsen<br>Sondre, ${MERKE}</p>`,
    '<p style="margin:32px 0 0;padding-top:16px;border-top:1px solid #dddddd;color:#555555;font-size:13px;">',
    `${grunn ? `${escHtml(grunn)}<br>` : ''}${escHtml(BUNNTEKST)}</p>`,
    '</div>',
    '</body>',
    '</html>',
  ].join('\n');
  return { emne: rentEmne, tekst, html };
}

const GRUNN_KUNDE = `Du får denne e-posten fordi bedriften har en avtale med ${MERKE}.`;

// Rett etter betalt bestilling: hva som skjer nå, og lenken til oppsettskjemaet.
export function velkomstEpost({ firma = '', kontakt = '', pakkeNavn = '', prisKr = 0, oppsettLenke = '' } = {}) {
  const bedrift = enLinje(firma, 80) || 'bedriften';
  const lenke = trygLenke(oppsettLenke);
  const pris = Number(prisKr) > 0 ? `${krTekst(prisKr)} i måneden` : 'månedspris';
  return byggEpost({
    emne: `Velkommen til ${MERKE} – neste steg for ${bedrift}`,
    hei: hilsen(kontakt),
    blokker: [
      `Takk for bestillingen! ${bedrift} har nå pakken ${pakkeNavn || ''} (${pris}, ingen binding). Kvitteringen kommer i en egen e-post.`,
      {
        punkter: [
          'Fortell oss om bedriften i skjemaet under: hva dere gjør, åpningstider og hvem som skal få beskjedene. Det tar fem minutter.',
          'Vi setter opp telefonsvareren og sender dere en e-post med koden dere taster på telefonen. Innen én virkedag.',
          'Dere taster koden. Fra da av blir samtaler dere ikke rekker, tatt av telefonsvareren, og beskjeden kommer på e-post.',
        ],
      },
      lenke ? { lenke, ledetekst: 'Fyll ut oppsettet her (lenken er bare for dere):', knapp: 'Fortell oss om bedriften' } : '',
      'Lurer dere på noe, svar på denne e-posten, så svarer Sondre selv.',
    ],
    grunn: GRUNN_KUNDE,
  });
}

export function oppsettMottattEpost({ firma = '', kontakt = '' } = {}) {
  const bedrift = enLinje(firma, 80) || 'bedriften';
  return byggEpost({
    emne: `Oppsettet er mottatt – ${bedrift}`,
    hei: hilsen(kontakt),
    blokker: [
      `Takk! Vi har fått det vi trenger om ${bedrift} og setter opp telefonsvareren nå.`,
      'Innen én virkedag får dere en e-post med telefonnummeret til telefonsvareren og koden dere taster for å sende samtaler dit. Dere trenger ikke gjøre noe før den kommer.',
    ],
    grunn: GRUNN_KUNDE,
  });
}

// Når telefonsvareren er klar: nummeret og kodene. kiNummer som +47… eller '55 00 12 34'.
export function klarEpost({ firma = '', kontakt = '', kiNummer = '' } = {}) {
  const bedrift = enLinje(firma, 80) || 'bedriften';
  const nummer = enLinje(kiNummer, 20).replace(/\s+/g, '');
  const sifre = nummer.replace(/^\+47/, '').replace(/\D/g, '');
  return byggEpost({
    emne: `Telefonsvareren er klar – ${bedrift}`,
    hei: hilsen(kontakt),
    blokker: [
      `Telefonsvareren til ${bedrift} er satt opp og svarer på ${nummer}. Nå gjenstår bare at dere sender samtaler dit.`,
      'Tast én av kodene på telefonen dere bruker i dag, og trykk ring:',
      {
        koder: [
          [`**61*${sifre}#`, 'når dere ikke svarer'],
          [`**67*${sifre}#`, 'når det er opptatt'],
          [`*21*${sifre}#`, 'alle samtaler, for eksempel utenom åpningstid'],
          ['##002#', 'slår av all viderekobling igjen'],
        ],
      },
      'Har dere sentralbord eller fasttelefon, setter teleoperatøren deres opp viderekoblingen. Si at samtalene skal gå til nummeret over.',
      'Prøv gjerne: ring deres eget nummer fra en annen telefon uten å svare, og se at beskjeden kommer på e-post.',
    ],
    grunn: GRUNN_KUNDE,
  });
}

// Kvittering hver gang en månedsbetaling har gått gjennom (invoice.paid). Fakturaen som PDF ligger hos Stripe.
export function kvitteringEpost({ firma = '', kontakt = '', pakkeNavn = '', belopKr = 0, periodeFra = '', periodeTil = '', fakturaLenke = '', fakturaNummer = '' } = {}) {
  const fra = datoTekst(periodeFra);
  const til = datoTekst(periodeTil);
  const periode = fra && til ? ` for perioden ${fra} til ${til}` : '';
  const belop = krTekst(belopKr);
  const lenke = trygLenke(fakturaLenke);
  return byggEpost({
    emne: `Kvittering fra ${MERKE}: ${belop}${fakturaNummer ? ` (${enLinje(fakturaNummer, 40)})` : ''}`,
    hei: hilsen(kontakt),
    blokker: [
      `Betalingen på ${belop} for ${pakkeNavn ? `pakken ${pakkeNavn}` : 'abonnementet'}${periode} har gått gjennom. Takk!`,
      `${FIRMA} er ikke mva-registrert, så beløpet er uten merverdiavgift.`,
      lenke ? { lenke, ledetekst: 'Fakturaen og kvitteringen som PDF finner dere hos Stripe:', knapp: 'Åpne fakturaen' } : '',
      'Abonnementet fornyes automatisk hver måned. Vil dere bytte pakke eller si opp, svar på denne e-posten, så ordner vi det samme dag.',
    ],
    grunn: GRUNN_KUNDE,
  });
}

export function betalingFeiletEpost({ firma = '', kontakt = '', nesteForsok = '' } = {}) {
  const bedrift = enLinje(firma, 80) || 'bedriften';
  const neste = datoTekst(nesteForsok);
  return byggEpost({
    emne: `Betalingen gikk ikke gjennom – ${bedrift}`,
    hei: hilsen(kontakt),
    blokker: [
      `Månedsbetalingen for ${MERKE} gikk ikke gjennom. Telefonsvareren virker som før inntil videre.`,
      neste ? `Stripe prøver kortet på nytt ${neste}. Går det heller ikke da, blir abonnementet avsluttet.` : 'Stripe prøver kortet på nytt om noen dager.',
      'Vil dere bytte kort, svar på denne e-posten, så sender vi en sikker lenke fra Stripe.',
    ],
    grunn: GRUNN_KUNDE,
  });
}

export function avsluttetEpost({ firma = '', kontakt = '' } = {}) {
  const bedrift = enLinje(firma, 80) || 'bedriften';
  return byggEpost({
    emne: `Abonnementet er avsluttet – ${bedrift}`,
    hei: hilsen(kontakt),
    blokker: [
      `Abonnementet på ${MERKE} for ${bedrift} er avsluttet, og telefonsvareren tar ikke lenger samtaler.`,
      'Husk å slå av viderekoblingen på telefonen: tast ##002# og trykk ring.',
      'Vil dere starte igjen senere, er det bare å bestille på nytt. Takk for at dere prøvde oss.',
    ],
    grunn: GRUNN_KUNDE,
  });
}

// Etter at Erik har ringt og bedriften ba om en lenke.
export function pitchEpost({ firma = '', kontakt = '', nettside = '' } = {}) {
  const navn = enLinje(kontakt, 80);
  const bedrift = enLinje(firma, 80) || 'bedriften deres';
  const o = trygtOpphav(nettside);
  return byggEpost({
    emne: `Telefonsvareren vi snakket om – ${bedrift}`,
    hei: navn ? `Hei, ${navn}!` : 'Hei!',
    blokker: [
      `Takk for praten med Erik, KI-assistenten vår. Her er lenken han lovet: alt om telefonsvareren som tar telefonen for ${bedrift} når ingen rekker det.`,
      {
        punkter: [
          'Dere beholder nummeret dere har, og taster én kode på telefonen.',
          'Hver samtale dere ikke tar, blir en kort e-post: hvem ringte, hva det gjaldt, og hva de ønsker.',
          'Fra 690 kr i måneden. Ingen binding, ingen oppstartspris, si opp når dere vil.',
        ],
      },
      { lenke: `${o}/#priser`, ledetekst: 'Les mer og bestill her (bestillingen tar to minutter):', knapp: 'Se telefonsvareren' },
      'Vil dere heller ta en kort prat først, svar på denne e-posten, så ringer Sondre.',
    ],
    grunn: `Du får denne e-posten fordi dere ba om en lenke da Erik fra ${MERKE} ringte.`,
  });
}

// Beskjed til Sondre (VARSEL_EPOST), for eksempel «Ny kunde». linjer: [[navn, verdi], …]
export function varselEpost({ emne = '', linjer = [] } = {}) {
  return byggEpost({
    emne: `${MERKE}: ${enLinje(emne, 100) || 'beskjed'}`,
    hei: 'Hei, Sondre!',
    blokker: [{ felt: linjer.map(([n, v]) => [enLinje(n, 40), enLinje(v, 300) || '–']) }, 'Alt står også i oversynet.'],
  });
}
