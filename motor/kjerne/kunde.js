// Kundene slik oversynet ser dem.
import { pakke } from './pakker.js';
import { trygtOpphav } from './epostmalar.js';

export const KUNDE_STATUSAR = Object.freeze(['ny', 'oppsett_mottatt', 'aktiv', 'betaling_feilet', 'stoppet']);
export const MAKS_LISTE = 200;

export function lesOppsettJson(verdi) {
  try {
    const o = verdi ? JSON.parse(verdi) : null;
    return o && typeof o === 'object' ? o : null;
  } catch {
    return null;
  }
}

export function kundeUt(k, env = {}) {
  const p = pakke(k.pakke);
  return {
    id: k.id,
    opprettet: k.opprettet,
    oppdatert: k.oppdatert,
    firma: k.firma ?? '',
    kontakt: k.kontakt ?? '',
    epost: k.epost ?? '',
    telefon: k.telefon ?? '',
    orgnr: k.orgnr ?? '',
    pakke: k.pakke,
    pakkeNavn: p?.navn || k.pakke,
    prisKr: p?.prisKr || 0,
    status: KUNDE_STATUSAR.includes(k.status) ? k.status : 'ny',
    periodeTil: k.periode_til ?? '',
    oppsett: lesOppsettJson(k.oppsett),
    oppsettMottatt: k.oppsett_mottatt ?? '',
    oppsettLenke: k.kode ? `${trygtOpphav(env?.NETTSIDE)}/oppsett.html?kode=${k.kode}` : '',
    notat: k.notat ?? '',
    agentId: k.agent_id ?? '',
    epostKode: k.epost_kode ?? '',
  };
}

export async function alleKunder(db, maks = MAKS_LISTE) {
  const { results } = await db.prepare('SELECT * FROM kunde ORDER BY opprettet DESC LIMIT ?').bind(maks).all();
  return results;
}

export async function hentKunde(db, id) {
  return db.prepare('SELECT * FROM kunde WHERE id = ?').bind(String(id ?? '')).first();
}
