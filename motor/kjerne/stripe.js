// Stripe: betalingssiden (Checkout, abonnement), webhook-signaturen og hva hver hendelse gjør med kunden.
// Bare web-API-er. Alle nettkall går gjennom fetch som sendes inn (testene bruker en falsk). Nøkkelen står bare i
// Authorization-hodet og kommer aldri i et svar eller en feilmelding.
import { likTekst } from './okt.js';
import { iso, nyId, nyKode, tekst as enLinje } from './lager.js';
import { pakke, stripePrisId } from './pakker.js';
import { sendEpost, erEpostadresse } from './epost.js';
import { velkomstEpost, kvitteringEpost, betalingFeiletEpost, avsluttetEpost, varselEpost, trygtOpphav } from './epostmalar.js';

export const STRIPE_API = 'https://api.stripe.com';
export const SIGNATUR_TOLERANSE_SEK = 300;
export const TIDSAVBRUDD_MS = 15_000;
export const PRODUKT = 'kontorpakken';
export const HENDINGAR = Object.freeze([
  'checkout.session.completed',
  'invoice.paid',
  'invoice.payment_failed',
  'customer.subscription.updated',
  'customer.subscription.deleted',
]);

// ---------- signatur (Stripe-Signature: t=<unix>,v1=<hex>[,v1=<hex>]) ----------

export function lesStripeSignatur(hode) {
  if (typeof hode !== 'string' || hode.length > 1000) return null;
  let t = 0;
  const v1 = [];
  for (const del of hode.split(',')) {
    const i = del.indexOf('=');
    if (i < 1) continue;
    const navn = del.slice(0, i).trim();
    const verdi = del.slice(i + 1).trim();
    if (navn === 't' && /^\d{1,12}$/.test(verdi)) t = Number(verdi);
    else if (navn === 'v1' && /^[0-9a-f]{64}$/i.test(verdi)) v1.push(verdi.toLowerCase());
  }
  return t > 0 && v1.length ? { t, v1 } : null;
}

export async function stripeSignaturHex(hemmelighet, t, kropp) {
  const koder = new TextEncoder();
  const nokkel = await crypto.subtle.importKey('raw', koder.encode(hemmelighet), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', nokkel, koder.encode(`${t}.${kropp}`));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// Til tester: et gyldig Stripe-Signature-hode for kroppen.
export async function lagStripeSignatur(hemmelighet, kropp, tSek) {
  return `t=${tSek},v1=${await stripeSignaturHex(hemmelighet, tSek, kropp)}`;
}

export async function sjekkStripeSignatur({ hode, kropp, hemmelighet, na = Date.now(), toleranseSek = SIGNATUR_TOLERANSE_SEK }) {
  if (typeof hemmelighet !== 'string' || !hemmelighet) return { ok: false, kode: 'ugyldig_signatur' };
  const sig = lesStripeSignatur(hode);
  if (!sig) return { ok: false, kode: 'ugyldig_signatur' };
  const ventet = await stripeSignaturHex(hemmelighet, sig.t, kropp);
  let treff = false;
  for (const v of sig.v1) if (likTekst(v, ventet)) treff = true;
  if (!treff) return { ok: false, kode: 'ugyldig_signatur' };
  if (Math.abs(Math.floor(na / 1000) - sig.t) > toleranseSek) return { ok: false, kode: 'for_gammel' };
  return { ok: true };
}

// ---------- kall til Stripe ----------

export class StripeFeil extends Error {
  constructor(melding, { status = 0, kode = '' } = {}) {
    super(melding);
    this.name = 'StripeFeil';
    this.status = status;
    this.kode = kode;
  }
}

export function skjemaKropp(felt) {
  const kropp = new URLSearchParams();
  for (const [navn, verdi] of Object.entries(felt || {})) {
    if (verdi === undefined || verdi === null || verdi === '') continue;
    kropp.append(navn, String(verdi));
  }
  return kropp.toString();
}

export async function stripeKall(env, sti, { metode = 'POST', felt = null } = {}, { fetch: hent = globalThis.fetch } = {}) {
  const hemmelig = typeof env?.STRIPE_SECRET_KEY === 'string' ? env.STRIPE_SECRET_KEY.trim() : '';
  if (!hemmelig) throw new StripeFeil('Stripe er ikke satt opp.', { kode: 'ikke_koblet_til' });
  const init = { method: metode, headers: { Authorization: `Bearer ${hemmelig}` }, signal: AbortSignal.timeout(TIDSAVBRUDD_MS) };
  if (felt) {
    init.headers['Content-Type'] = 'application/x-www-form-urlencoded';
    init.body = skjemaKropp(felt);
  }
  let svar;
  try {
    svar = await hent(`${STRIPE_API}${sti}`, init);
  } catch {
    throw new StripeFeil('Fikk ikke kontakt med Stripe.', { kode: 'nettfeil' });
  }
  let data = null;
  try {
    data = await svar.json();
  } catch {
    data = null;
  }
  if (!svar.ok) {
    const raa = data?.error?.code || data?.error?.type || '';
    const kode = typeof raa === 'string' ? raa.replace(/[^a-z0-9_]/gi, '').slice(0, 60) : '';
    throw new StripeFeil(`Stripe svarte ${svar.status}${kode ? ` (${kode})` : ''}.`, { status: svar.status, kode });
  }
  if (!data || typeof data !== 'object') throw new StripeFeil('Stripe svarte uten innhold.', { status: svar.status, kode: 'tomt_svar' });
  return data;
}

// ---------- betalingssiden ----------

export function kasseFelt(env, { pakkeId, nettside }) {
  const p = pakke(pakkeId);
  const prisId = stripePrisId(env, pakkeId);
  if (!p || !prisId) throw new StripeFeil('Prisen for pakken er ikke satt opp.', { kode: 'ikke_koblet_til' });
  const o = trygtOpphav(nettside);
  const felt = {
    mode: 'subscription',
    'line_items[0][price]': prisId,
    'line_items[0][quantity]': '1',
    success_url: `${o}/takk.html?okt={CHECKOUT_SESSION_ID}`,
    cancel_url: `${o}/#priser`,
    locale: 'nb',
    'metadata[produkt]': PRODUKT,
    'metadata[pakke]': p.id,
    'subscription_data[metadata][produkt]': PRODUKT,
    'subscription_data[metadata][pakke]': p.id,
    'subscription_data[description]': `Kontorpakken – ${p.navn}`,
    billing_address_collection: 'required',
    'tax_id_collection[enabled]': 'true',
    'phone_number_collection[enabled]': 'true',
    'custom_fields[0][key]': 'firma',
    'custom_fields[0][label][type]': 'custom',
    'custom_fields[0][label][custom]': 'Bedriftens navn',
    'custom_fields[0][type]': 'text',
    'custom_fields[0][text][maximum_length]': '80',
    'custom_fields[1][key]': 'kontakt',
    'custom_fields[1][label][type]': 'custom',
    'custom_fields[1][label][custom]': 'Kontaktperson',
    'custom_fields[1][type]': 'text',
    'custom_fields[1][optional]': 'true',
    'custom_fields[1][text][maximum_length]': '80',
  };
  if (typeof env?.STRIPE_MANAGED_PAYMENTS === 'string' && env.STRIPE_MANAGED_PAYMENTS.trim() === 'av') felt['managed_payments[enabled]'] = 'false';
  return felt;
}

function trygUrl(verdi) {
  return typeof verdi === 'string' && /^https:\/\/[^\s"'<>]+$/.test(verdi) ? verdi : '';
}

// -> { id, url } (adressen til Stripe sin betalingsside)
export async function lagKasse(env, args, valg = {}) {
  const data = await stripeKall(env, '/v1/checkout/sessions', { felt: kasseFelt(env, args) }, valg);
  const url = trygUrl(data.url);
  if (!url) throw new StripeFeil('Stripe ga ingen adresse til betalingssiden.', { kode: 'tomt_svar' });
  return { id: typeof data.id === 'string' ? data.id : '', url };
}

// ---------- hendelser ----------

const idTekst = (v) => (typeof v === 'string' ? v.slice(0, 120) : v && typeof v === 'object' && typeof v.id === 'string' ? v.id.slice(0, 120) : '');
const fraUnix = (s) => (Number.isFinite(Number(s)) && Number(s) > 0 ? new Date(Number(s) * 1000).toISOString() : '');

export function erHending(data) {
  return Boolean(
    data && typeof data === 'object' && typeof data.id === 'string' && /^evt_[A-Za-z0-9]+$/.test(data.id) && typeof data.type === 'string' &&
    data.data && typeof data.data === 'object' && data.data.object && typeof data.data.object === 'object',
  );
}

function egetFelt(obj, key) {
  const liste = Array.isArray(obj?.custom_fields) ? obj.custom_fields : [];
  const f = liste.find((x) => x?.key === key);
  return enLinje(f?.text?.value, 80);
}

export function lesKasseFerdig(obj = {}) {
  const kd = obj.customer_details && typeof obj.customer_details === 'object' ? obj.customer_details : {};
  const taxIds = Array.isArray(kd.tax_ids) ? kd.tax_ids : [];
  return {
    oktId: idTekst(obj.id),
    produkt: enLinje(obj.metadata?.produkt, 40),
    pakke: enLinje(obj.metadata?.pakke, 20),
    mode: enLinje(obj.mode, 20),
    betalt: enLinje(obj.payment_status, 30),
    stripeKundeId: idTekst(obj.customer),
    abonnementId: idTekst(obj.subscription),
    epost: enLinje(kd.email || obj.customer_email, 254).toLowerCase(),
    navn: enLinje(kd.name, 80),
    telefon: enLinje(kd.phone, 30),
    orgnr: enLinje(taxIds[0]?.value, 30),
    firma: egetFelt(obj, 'firma'),
    kontakt: egetFelt(obj, 'kontakt'),
  };
}

export function lesFaktura(obj = {}) {
  const linje = Array.isArray(obj.lines?.data) ? obj.lines.data[0] : null;
  const sub = idTekst(obj.subscription) || idTekst(obj.parent?.subscription_details?.subscription);
  return {
    fakturaId: idTekst(obj.id),
    stripeKundeId: idTekst(obj.customer),
    abonnementId: sub,
    belopOre: Number.isFinite(Number(obj.amount_paid)) ? Math.max(0, Math.round(Number(obj.amount_paid))) : 0,
    periodeFra: fraUnix(linje?.period?.start),
    periodeTil: fraUnix(linje?.period?.end),
    lenke: trygUrl(obj.hosted_invoice_url),
    nummer: enLinje(obj.number, 40),
    nesteForsok: fraUnix(obj.next_payment_attempt),
    betalt: fraUnix(obj.status_transitions?.paid_at),
  };
}

export function lesAbonnement(obj = {}) {
  const slutt = obj.current_period_end ?? (Array.isArray(obj.items?.data) ? obj.items.data[0]?.current_period_end : undefined);
  return { abonnementId: idTekst(obj.id), stripeKundeId: idTekst(obj.customer), status: enLinje(obj.status, 30), periodeTil: fraUnix(slutt) };
}

async function hentKundeForStripe(db, { abonnementId = '', stripeKundeId = '' }) {
  if (abonnementId) {
    const r = await db.prepare('SELECT * FROM kunde WHERE stripe_abonnement_id = ?').bind(abonnementId).first();
    if (r) return r;
  }
  if (stripeKundeId) return db.prepare('SELECT * FROM kunde WHERE stripe_kunde_id = ?').bind(stripeKundeId).first();
  return null;
}

async function settKunde(db, id, felt, naMs) {
  const navn = Object.keys(felt);
  await db.prepare(`UPDATE kunde SET ${navn.map((k) => `${k} = ?`).join(', ')}, oppdatert = ? WHERE id = ?`).bind(...navn.map((k) => felt[k]), iso(naMs), id).run();
}

async function tilKunde(env, kunde, e, naMs, valg) {
  if (!erEpostadresse(kunde.epost)) return { sendt: false, feil: 'ingen_adresse' };
  return sendEpost(env, { til: kunde.epost, emne: e.emne, tekst: e.tekst, html: e.html, kundeId: kunde.id, naMs }, valg);
}

async function tilSondre(env, emne, linjer, naMs, valg) {
  const til = typeof env?.VARSEL_EPOST === 'string' ? env.VARSEL_EPOST.trim() : '';
  if (!erEpostadresse(til)) return null;
  const e = varselEpost({ emne, linjer });
  return sendEpost(env, { til, emne: e.emne, tekst: e.tekst, html: e.html, naMs }, valg);
}

// Tar imot én hendelse (etter at signaturen er sjekket). Idempotent på hendelsens id.
// -> { handling: 'ny_kunde' | 'kvittering' | 'betaling_feilet' | 'oppdatert' | 'stoppet' | 'ignorert' | 'gjentatt', kundeId? }
export async function behandleHending(env, hending, { naMs = Date.now(), fetch } = {}) {
  const db = env.DB;
  if (!erHending(hending)) throw new TypeError('Ikke en Stripe-hendelse.');
  const valg = fetch ? { fetch } : {};
  try {
    await db.prepare('INSERT INTO hending (id, type, mottatt) VALUES (?, ?, ?)').bind(hending.id, hending.type.slice(0, 80), iso(naMs)).run();
  } catch (e) {
    if (/UNIQUE|constraint/i.test(String(e?.message))) return { handling: 'gjentatt' };
    throw e;
  }
  const obj = hending.data.object;

  if (hending.type === 'checkout.session.completed') {
    const k = lesKasseFerdig(obj);
    if (k.produkt !== PRODUKT || k.mode !== 'subscription') return { handling: 'ignorert', grunn: 'ikke_kontorpakken' };
    if (!['paid', 'no_payment_required'].includes(k.betalt)) return { handling: 'ignorert', grunn: 'ikke_betalt' };
    const p = pakke(k.pakke);
    if (!p) {
      await tilSondre(env, 'Bestilling med ukjent pakke', [['Økt', k.oktId], ['E-post', k.epost], ['Pakke', k.pakke]], naMs, valg);
      return { handling: 'ignorert', grunn: 'ukjent_pakke' };
    }
    if (k.oktId && (await db.prepare('SELECT id FROM kunde WHERE stripe_okt_id = ?').bind(k.oktId).first())) return { handling: 'gjentatt' };
    const kunde = {
      id: nyId(),
      kode: nyKode(),
      firma: k.firma || k.navn || '',
      kontakt: k.kontakt || k.navn || '',
      epost: k.epost,
      telefon: k.telefon,
      orgnr: k.orgnr,
      pakke: p.id,
      stripe_kunde_id: k.stripeKundeId,
      stripe_abonnement_id: k.abonnementId,
      stripe_okt_id: k.oktId,
    };
    const na = iso(naMs);
    await db
      .prepare(
        'INSERT INTO kunde (id, opprettet, oppdatert, kode, firma, kontakt, epost, telefon, orgnr, pakke, status, stripe_kunde_id, stripe_abonnement_id, stripe_okt_id) ' +
          'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .bind(kunde.id, na, na, kunde.kode, kunde.firma, kunde.kontakt, kunde.epost, kunde.telefon, kunde.orgnr, kunde.pakke, 'ny', kunde.stripe_kunde_id, kunde.stripe_abonnement_id, kunde.stripe_okt_id)
      .run();
    const nettside = trygtOpphav(env?.NETTSIDE);
    const e = velkomstEpost({ firma: kunde.firma, kontakt: kunde.kontakt, pakkeNavn: p.navn, prisKr: p.prisKr, oppsettLenke: `${nettside}/oppsett.html?kode=${kunde.kode}` });
    await tilKunde(env, kunde, e, naMs, valg);
    await tilSondre(env, `Ny kunde: ${kunde.firma || kunde.epost}`, [['Bedrift', kunde.firma], ['Kontakt', kunde.kontakt], ['E-post', kunde.epost], ['Telefon', kunde.telefon], ['Pakke', p.navn]], naMs, valg);
    return { handling: 'ny_kunde', kundeId: kunde.id };
  }

  if (hending.type === 'invoice.paid') {
    const f = lesFaktura(obj);
    if (f.belopOre <= 0) return { handling: 'ignorert', grunn: 'null_belop' };
    const kunde = await hentKundeForStripe(db, f);
    if (!kunde) return { handling: 'ignorert', grunn: 'ukjent_kunde' };
    try {
      await db
        .prepare('INSERT INTO betaling (id, kunde_id, stripe_faktura_id, betalt, belop_ore, periode_fra, periode_til, lenke, nummer) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(nyId(), kunde.id, f.fakturaId || nyId(), f.betalt || iso(naMs), f.belopOre, f.periodeFra, f.periodeTil, f.lenke, f.nummer)
        .run();
    } catch (e) {
      if (/UNIQUE|constraint/i.test(String(e?.message))) return { handling: 'gjentatt' };
      throw e;
    }
    const felt = {};
    if (f.periodeTil) felt.periode_til = f.periodeTil;
    if (kunde.status === 'betaling_feilet') felt.status = kunde.oppsett ? 'aktiv' : 'ny';
    if (!kunde.stripe_abonnement_id && f.abonnementId) felt.stripe_abonnement_id = f.abonnementId;
    if (Object.keys(felt).length) await settKunde(db, kunde.id, felt, naMs);
    const p = pakke(kunde.pakke);
    const e = kvitteringEpost({ firma: kunde.firma, kontakt: kunde.kontakt, pakkeNavn: p?.navn || '', belopKr: f.belopOre / 100, periodeFra: f.periodeFra, periodeTil: f.periodeTil, fakturaLenke: f.lenke, fakturaNummer: f.nummer });
    await tilKunde(env, kunde, e, naMs, valg);
    return { handling: 'kvittering', kundeId: kunde.id };
  }

  if (hending.type === 'invoice.payment_failed') {
    const f = lesFaktura(obj);
    const kunde = await hentKundeForStripe(db, f);
    if (!kunde) return { handling: 'ignorert', grunn: 'ukjent_kunde' };
    if (kunde.status !== 'stoppet') await settKunde(db, kunde.id, { status: 'betaling_feilet' }, naMs);
    await tilKunde(env, kunde, betalingFeiletEpost({ firma: kunde.firma, kontakt: kunde.kontakt, nesteForsok: f.nesteForsok }), naMs, valg);
    await tilSondre(env, `Betaling feilet: ${kunde.firma || kunde.epost}`, [['Bedrift', kunde.firma], ['E-post', kunde.epost], ['Nytt forsøk', f.nesteForsok || 'ukjent']], naMs, valg);
    return { handling: 'betaling_feilet', kundeId: kunde.id };
  }

  if (hending.type === 'customer.subscription.updated' || hending.type === 'customer.subscription.deleted') {
    const a = lesAbonnement(obj);
    const kunde = await hentKundeForStripe(db, a);
    if (!kunde) return { handling: 'ignorert', grunn: 'ukjent_kunde' };
    const felt = {};
    if (a.periodeTil) felt.periode_til = a.periodeTil;
    const slutt = hending.type === 'customer.subscription.deleted' || a.status === 'canceled';
    if (slutt) felt.status = 'stoppet';
    else if (['past_due', 'unpaid'].includes(a.status) && kunde.status !== 'stoppet') felt.status = 'betaling_feilet';
    else if (a.status === 'active' && kunde.status === 'betaling_feilet') felt.status = kunde.oppsett ? 'aktiv' : 'ny';
    if (Object.keys(felt).length) await settKunde(db, kunde.id, felt, naMs);
    if (slutt && kunde.status !== 'stoppet') {
      await tilKunde(env, kunde, avsluttetEpost({ firma: kunde.firma, kontakt: kunde.kontakt }), naMs, valg);
      await tilSondre(env, `Abonnement avsluttet: ${kunde.firma || kunde.epost}`, [['Bedrift', kunde.firma], ['E-post', kunde.epost]], naMs, valg);
      return { handling: 'stoppet', kundeId: kunde.id };
    }
    return { handling: 'oppdatert', kundeId: kunde.id };
  }

  return { handling: 'ignorert', grunn: 'ukjent_type' };
}
