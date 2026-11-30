// Innlogging i oversynet (bare Sondre): passordet sjekkes mot ADMIN_PASSORD_HASH (PBKDF2), og økten er en signert
// informasjonskapsel (HMAC med OKT_HEMMELIGHET) som varer 12 timer. Ingen økt-tabell. Innloggingsforsøk telles per
// sted (en kode av IP-adressen) så passordet ikke kan gjettes i stor stil.
import { feil } from './svar.js';
import { iso, sha256Hex } from './lager.js';

export const OKT_SEK = 12 * 3600;
export const PBKDF2_ITERASJONER = 100_000;
export const KAKE = 'kp_okt';
export const MAKS_FORSOK = 10;
export const FORSOK_VINDU_SEK = 15 * 60;

const koder = new TextEncoder();

function hex(bytes) {
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function fraHex(tekst) {
  if (typeof tekst !== 'string' || tekst.length % 2 || !/^[0-9a-f]*$/i.test(tekst) || !tekst) return null;
  return new Uint8Array(tekst.match(/../g).map((h) => parseInt(h, 16)));
}

// Sammenligner i konstant tid, så tiden ikke røper hvor mange tegn som stemte.
export function likTekst(a, b) {
  const x = koder.encode(String(a ?? ''));
  const y = koder.encode(String(b ?? ''));
  let ulik = x.length ^ y.length;
  const n = Math.max(x.length, y.length);
  for (let i = 0; i < n; i++) ulik |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return ulik === 0;
}

export async function hmacHex(hemmelighet, tekst) {
  const nokkel = await crypto.subtle.importKey('raw', koder.encode(hemmelighet), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(new Uint8Array(await crypto.subtle.sign('HMAC', nokkel, koder.encode(tekst))));
}

// -> 'pbkdf2$100000$<salt hex>$<hash hex>'
export async function lagPassordHash(passord, { iterasjoner = PBKDF2_ITERASJONER, salt } = {}) {
  const s = salt || crypto.getRandomValues(new Uint8Array(16));
  const nokkel = await crypto.subtle.importKey('raw', koder.encode(String(passord)), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: s, iterations: iterasjoner }, nokkel, 256);
  return `pbkdf2$${iterasjoner}$${hex(s)}$${hex(new Uint8Array(bits))}`;
}

export async function sjekkPassord(passord, hashTekst) {
  if (typeof passord !== 'string' || !passord || passord.length > 200) return false;
  const deler = String(hashTekst ?? '').split('$');
  if (deler.length !== 4 || deler[0] !== 'pbkdf2') return false;
  const iter = Number(deler[1]);
  if (!Number.isInteger(iter) || iter < 1000 || iter > 10_000_000) return false;
  const salt = fraHex(deler[2]);
  if (!salt) return false;
  return likTekst(await lagPassordHash(passord, { iterasjoner: iter, salt }), hashTekst);
}

export function erHttps(request) {
  try {
    return new URL(request.url).protocol === 'https:';
  } catch {
    return false;
  }
}

export function lesKake(request) {
  const hode = request.headers.get('Cookie') || '';
  for (const del of hode.split(';')) {
    const [navn, ...rest] = del.trim().split('=');
    if (navn === KAKE) return rest.join('=');
  }
  return '';
}

function hemmelighet(env) {
  return typeof env?.OKT_HEMMELIGHET === 'string' && env.OKT_HEMMELIGHET.length >= 16 ? env.OKT_HEMMELIGHET : '';
}

export async function lagOktVerdi(env, naMs = Date.now()) {
  const h = hemmelighet(env);
  if (!h) throw new Error('OKT_HEMMELIGHET mangler');
  const t = String(Math.floor(naMs / 1000));
  return `${t}.${await hmacHex(h, `okt.${t}`)}`;
}

export function kakeHode(request, verdi, maxAge = OKT_SEK) {
  return `${KAKE}=${verdi}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${erHttps(request) ? '; Secure' : ''}`;
}

export async function lesOkt(env, request, naMs = Date.now()) {
  const h = hemmelighet(env);
  if (!h) return false;
  const m = /^(\d{1,12})\.([0-9a-f]{64})$/.exec(lesKake(request));
  if (!m) return false;
  const alder = Math.floor(naMs / 1000) - Number(m[1]);
  if (alder < -60 || alder > OKT_SEK) return false;
  return likTekst(m[2], await hmacHex(h, `okt.${m[1]}`));
}

// null når Sondre er logget inn, ellers et ferdig 401-svar.
export async function krevAdmin(env, request, naMs = Date.now()) {
  return (await lesOkt(env, request, naMs)) ? null : feil(401, 'ikke_innlogget', 'Logg inn i oversynet først.');
}

// ---------- innloggingsforsøk ----------

export async function ipHash(ip) {
  return (await sha256Hex(`forsok.${ip}`)).slice(0, 32);
}

// -> { ok: true } eller { ok: false, ventSek }
export async function sjekkForsok(db, ip, naMs = Date.now()) {
  const rad = await db.prepare('SELECT antall, forst FROM forsok WHERE ip_hash = ?').bind(await ipHash(ip)).first();
  if (!rad) return { ok: true };
  const start = Date.parse(rad.forst);
  const slutt = start + FORSOK_VINDU_SEK * 1000;
  if (!Number.isFinite(start) || naMs >= slutt) return { ok: true };
  if (Number(rad.antall) >= MAKS_FORSOK) return { ok: false, ventSek: Math.ceil((slutt - naMs) / 1000) };
  return { ok: true };
}

export async function registrerForsok(db, ip, naMs = Date.now()) {
  const hash = await ipHash(ip);
  const rad = await db.prepare('SELECT antall, forst FROM forsok WHERE ip_hash = ?').bind(hash).first();
  const start = rad ? Date.parse(rad.forst) : NaN;
  if (!rad || !Number.isFinite(start) || naMs >= start + FORSOK_VINDU_SEK * 1000) {
    await db.prepare('INSERT OR REPLACE INTO forsok (ip_hash, antall, forst) VALUES (?, 1, ?)').bind(hash, iso(naMs)).run();
    return;
  }
  await db.prepare('UPDATE forsok SET antall = antall + 1 WHERE ip_hash = ?').bind(hash).run();
}

export async function nullstillForsok(db, ip) {
  await db.prepare('DELETE FROM forsok WHERE ip_hash = ?').bind(await ipHash(ip)).run();
}
