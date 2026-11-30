// Små hjelpere for tid, id-er og databasen (D1).
export function iso(ms = Date.now()) {
  return new Date(ms).toISOString();
}

export function omDager(ms, dager) {
  return new Date(ms + dager * 86_400_000).toISOString();
}

export function nyId() {
  return crypto.randomUUID();
}

// En kode som er trygg i en lenke: 24 tegn fra et stort alfabet.
export function nyKode(lengde = 24) {
  const tegn = 'abcdefghijkmnpqrstuvwxyz23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(lengde));
  return [...bytes].map((b) => tegn[b % tegn.length]).join('');
}

export async function sha256Hex(tekst) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(tekst));
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function tekst(verdi, maks = 200) {
  return typeof verdi === 'string' ? verdi.replace(/\s+/g, ' ').trim().slice(0, maks) : '';
}

// Sletter gammelt innhold i utboksen (slettes-datoen er passert).
export async function slettGammelt(db, naMs = Date.now()) {
  await db.prepare('DELETE FROM utboks WHERE slettes <= ?').bind(iso(naMs)).run();
}
