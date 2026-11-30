// Norske telefonnumre: tolke, vise og sammenligne. Ren logikk som både nettleser og server bruker.

const FEIL_GENERELL = 'Skriv et norsk telefonnummer med åtte siffer.';
const FEIL_NOD = 'Nødnumre kan ikke brukes her. Skriv et vanlig telefonnummer med åtte siffer.';
const FEIL_FEMSIFRET = 'Femsifrede numre kan ikke brukes her. Skriv et vanlig telefonnummer med åtte siffer.';
const FEIL_SPESIAL =
  'Numre som starter på 0, 1 eller 8, er spesialnumre og kan ikke brukes her. Skriv et vanlig telefonnummer med åtte siffer.';
const FEIL_UTLAND = 'Vi kan bare bruke norske telefonnumre. Skriv åtte siffer, med eller uten +47.';

// Mellomrom, bindestrek (også de «pene» fra nettsider), punktum og parentes er lov mellom sifrene.
const SKILLETEGN = /[\s\-\u{2010}\u{2011}\u{2013}.()]/gu;
const NODNUMRE = new Set(['110', '112', '113', '911', '120', '1412', '116117']);

function avvist(feil) {
  return { ok: false, feil };
}

// '22 33 44 55', '+47 22334455', '0047…' eller '47…' -> { ok, e164, nasjonalt, visning, mobil }.
export function normaliserNummer(tekst) {
  if (typeof tekst !== 'string' || tekst.length > 40) return avvist(FEIL_GENERELL);
  const rent = tekst.replace(SKILLETEGN, '');
  if (!/^\+?\d+$/.test(rent)) return avvist(FEIL_GENERELL);

  let nasjonalt = rent;
  if (rent.startsWith('+')) {
    if (!rent.startsWith('+47')) return avvist(FEIL_UTLAND);
    nasjonalt = rent.slice(3);
  } else if (rent.startsWith('00')) {
    if (!rent.startsWith('0047')) return avvist(FEIL_UTLAND);
    nasjonalt = rent.slice(4);
  } else if (rent.length === 10 && rent.startsWith('47')) {
    nasjonalt = rent.slice(2);
  }

  if (NODNUMRE.has(nasjonalt)) return avvist(FEIL_NOD);
  if (nasjonalt.length === 5 && nasjonalt.startsWith('0')) return avvist(FEIL_FEMSIFRET);
  if (nasjonalt.length !== 8) return avvist(FEIL_GENERELL);
  if ('018'.includes(nasjonalt[0])) return avvist(FEIL_SPESIAL);

  return {
    ok: true,
    e164: `+47${nasjonalt}`,
    nasjonalt,
    visning: nasjonalt.replace(/(\d\d)(?=\d)/g, '$1 '),
    mobil: nasjonalt[0] === '4' || nasjonalt[0] === '9',
  };
}

// Sant når a og b er samme nummer, uansett hvordan de er skrevet. Usant hvis ett av dem er ugyldig.
export function sammeNummer(a, b) {
  const en = normaliserNummer(a);
  const to = normaliserNummer(b);
  return en.ok && to.ok && en.e164 === to.e164;
}
