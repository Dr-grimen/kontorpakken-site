// Felles hjelp for testene: falsk Pages-kontekst, forespørsler, falsk fetch og et innlogget oversyn.
import { lagD1 } from '../verktoy/d1-node.mjs';
import { lagPassordHash } from '../kjerne/okt.js';
import { lagStripeSignatur } from '../kjerne/stripe.js';
import { loggInn } from '../functions/api/logg-inn.js';

export const OPPHAV = 'http://localhost:8788';
export const NA = Date.parse('2026-12-01T10:00:00Z');
export const NYNORSK = /(?<!\p{L})(ikkje|eit|ein|berre|kva|korleis|frå|dykk|noko|nokon|førespurnad|opningstider)(?!\p{L})/iu;
export const PASSORD = 'test-passord-123';

let hashCache;
export async function passordHash() {
  hashCache ??= await lagPassordHash(PASSORD, { iterasjoner: 1000 });
  return hashCache;
}

export async function lagMiljo(ekstra = {}) {
  return {
    DB: lagD1(),
    NETTSIDE: 'https://dataindokalo.site',
    OKT_HEMMELIGHET: 'test-hemmelighet-som-er-lang-nok-32',
    ADMIN_PASSORD_HASH: await passordHash(),
    EPOST_SEND_DISABLED: 'nei',
    EPOST_FRA: 'hei@dataindokalo.site',
    EPOST_NAMN: 'Kontorpakken',
    BREVO_API_KEY: 'brevo-testnokkel',
    STRIPE_SECRET_KEY: 'sk_test_testnokkel',
    STRIPE_WEBHOOK_SECRET: 'whsec_testhemmelighet',
    STRIPE_PRIS_LITEN: 'price_liten0000001',
    STRIPE_PRIS_MIDDELS: 'price_middels00001',
    STRIPE_PRIS_STOR: 'price_stor00000001',
    STRIPE_MANAGED_PAYMENTS: 'av',
    KALL_NOKKEL: 'kall-testnokkel-123',
    UTRINGING_PA: 'nei',
    ELEVENLABS_API_KEY: 'el-testnokkel',
    ELEVENLABS_UTRINGING_AGENT_ID: 'agent_test1',
    ELEVENLABS_UTRINGING_VERKTOY_ID: 'tool_test1',
    ELEVENLABS_UTRINGING_NUMMER_ID: 'phnum_test1',
    ELEVENLABS_STEMME: 'EpYEY8MWJrUGskHBoNMA',
    ...ekstra,
  };
}

export function lagRequest(sti, { metode = 'GET', kropp, hoder = {}, ip = '203.0.113.7', opphav = OPPHAV, origin = opphav, kake = '' } = {}) {
  const headers = { 'cf-connecting-ip': ip, ...hoder };
  const harType = Object.keys(headers).some((k) => k.toLowerCase() === 'content-type');
  if (kropp !== undefined && !harType) headers['content-type'] = 'application/json';
  if (origin) headers.origin = origin;
  if (kake) headers.cookie = kake;
  const body = kropp === undefined ? undefined : typeof kropp === 'string' ? kropp : JSON.stringify(kropp);
  return new Request(`${opphav}${sti}`, { method: metode, headers, body });
}

export function lagKontekst(request, env, params = {}) {
  const ventende = [];
  return { request, env, params, data: {}, waitUntil: (l) => ventende.push(l), ferdig: () => Promise.all(ventende) };
}

export function kakeFra(svar) {
  const alle = svar.headers.getSetCookie();
  return alle.length ? alle[0].split(';')[0] : '';
}

export async function kall(behandler, sti, env, valg = {}) {
  const { na = NA, params = {}, fetch, ...rest } = valg;
  const ctx = lagKontekst(lagRequest(sti, rest), env, params);
  const svar = await behandler(ctx, { na, ...(fetch ? { fetch } : {}) });
  await ctx.ferdig();
  let data = null;
  if (svar.status !== 204 && svar.status !== 303) data = await svar.json();
  return { svar, data, kake: kakeFra(svar) };
}

export async function innlogget(env) {
  const { svar, kake } = await kall(loggInn, '/api/logg-inn', env, { metode: 'POST', kropp: { passord: PASSORD } });
  if (svar.status !== 200) throw new Error(`innlogging feilet: ${svar.status}`);
  return kake;
}

// Falsk fetch: svarFor(url, init) -> { status?, body? }. Kallene samles i hent.kall.
export function fakeFetch(svarFor = () => ({ status: 200, body: {} })) {
  const kallene = [];
  const hent = async (url, init = {}) => {
    kallene.push({ url: String(url), init });
    const s = (await svarFor(String(url), init)) || {};
    return new Response(JSON.stringify(s.body ?? {}), { status: s.status ?? 200, headers: { 'content-type': 'application/json' } });
  };
  hent.kall = kallene;
  return hent;
}

export async function rader(env, sql, ...bind) {
  const { results } = await env.DB.prepare(sql).bind(...bind).all();
  return results;
}

export function stripeHending(type, object, id = 'evt_test0001') {
  return { id, type, data: { object } };
}

export async function signertWebhook(env, hending, { na = NA, hemmelighet = env.STRIPE_WEBHOOK_SECRET } = {}) {
  const kropp = JSON.stringify(hending);
  const sig = await lagStripeSignatur(hemmelighet, kropp, Math.floor(na / 1000));
  return { metode: 'POST', kropp, hoder: { 'content-type': 'application/json', 'stripe-signature': sig }, origin: '' };
}

export const KASSE_OBJEKT = Object.freeze({
  id: 'cs_test_okt1',
  mode: 'subscription',
  payment_status: 'paid',
  customer: 'cus_test1',
  subscription: 'sub_test1',
  metadata: { produkt: 'kontorpakken', pakke: 'middels' },
  customer_details: { email: 'Post@Firma.Eksempel', name: 'Kari Nordmann', phone: '+4791234567', tax_ids: [{ type: 'no_vat', value: '987654321MVA' }] },
  custom_fields: [{ key: 'firma', text: { value: 'Bergen Snekkerservice AS' } }, { key: 'kontakt', text: { value: 'Kari' } }],
});

export const FAKTURA_OBJEKT = Object.freeze({
  id: 'in_test1',
  customer: 'cus_test1',
  subscription: 'sub_test1',
  amount_paid: 119000,
  number: 'KP-0001',
  hosted_invoice_url: 'https://invoice.stripe.com/i/test1',
  status_transitions: { paid_at: 1796119200 },
  lines: { data: [{ period: { start: 1796119200, end: 1798797600 } }] },
});
