import test from 'node:test';
import assert from 'node:assert/strict';
import { lesStripeSignatur, sjekkStripeSignatur, lagStripeSignatur, kasseFelt, lagKasse, lesKasseFerdig, lesFaktura, lesAbonnement, behandleHending, erHending, StripeFeil } from '../kjerne/stripe.js';
import { lagMiljo, fakeFetch, rader, NA, stripeHending, KASSE_OBJEKT, FAKTURA_OBJEKT, NYNORSK } from './_hjelp.mjs';

test('signatur: gyldig, tuklet, for gammel, flere v1', async () => {
  const kropp = '{"id":"evt_1"}';
  const t = Math.floor(NA / 1000);
  const hode = await lagStripeSignatur('whsec_x', kropp, t);
  assert.deepEqual(lesStripeSignatur(hode), { t, v1: [hode.split('v1=')[1]] });
  assert.equal((await sjekkStripeSignatur({ hode, kropp, hemmelighet: 'whsec_x', na: NA })).ok, true);
  assert.equal((await sjekkStripeSignatur({ hode, kropp: kropp + ' ', hemmelighet: 'whsec_x', na: NA })).kode, 'ugyldig_signatur');
  assert.equal((await sjekkStripeSignatur({ hode, kropp, hemmelighet: 'whsec_y', na: NA })).kode, 'ugyldig_signatur');
  assert.equal((await sjekkStripeSignatur({ hode, kropp, hemmelighet: 'whsec_x', na: NA + 301_000 })).kode, 'for_gammel');
  assert.equal((await sjekkStripeSignatur({ hode: `t=${t},v1=${'0'.repeat(64)},v1=${hode.split('v1=')[1]}`, kropp, hemmelighet: 'whsec_x', na: NA })).ok, true);
  assert.equal(lesStripeSignatur(`t=${t},v0=abc`), null);
  assert.equal((await sjekkStripeSignatur({ hode, kropp, hemmelighet: '', na: NA })).ok, false);
});

test('kasseFelt: abonnement, riktig pris, tilbake til nettsiden, firma og kontaktperson som egne felt', async () => {
  const env = await lagMiljo();
  const felt = kasseFelt(env, { pakkeId: 'agent', nettside: 'https://dataindokalo.site' });
  assert.equal(felt.mode, 'subscription');
  assert.equal(felt['line_items[0][price]'], 'price_agent0000001');
  assert.equal(felt.success_url, 'https://dataindokalo.site/takk.html?okt={CHECKOUT_SESSION_ID}');
  assert.equal(felt.cancel_url, 'https://dataindokalo.site/#priser');
  assert.equal(felt['metadata[produkt]'], 'kontorpakken');
  assert.equal(felt['subscription_data[metadata][pakke]'], 'agent');
  assert.equal(felt['custom_fields[0][key]'], 'firma');
  assert.equal(felt['custom_fields[1][optional]'], 'true');
  assert.equal(felt['managed_payments[enabled]'], 'false');
  assert.equal(felt['tax_id_collection[enabled]'], 'true');
  assert.throws(() => kasseFelt(env, { pakkeId: 'gull', nettside: 'https://dataindokalo.site' }), StripeFeil);
  assert.throws(() => kasseFelt({ ...env, STRIPE_PRIS_BEGGE: '' }, { pakkeId: 'begge', nettside: 'https://dataindokalo.site' }), /ikke satt opp/);
  // usikkert opphav -> standard nettside
  assert.equal(kasseFelt(env, { pakkeId: 'ringer', nettside: 'http://ond.eksempel' }).cancel_url, 'https://dataindokalo.site/#priser');
});

test('lagKasse: kaller Stripe med nøkkelen i hodet og gir adressen; feil blir StripeFeil uten nøkkel', async () => {
  const env = await lagMiljo();
  const hent = fakeFetch(() => ({ status: 200, body: { id: 'cs_1', url: 'https://checkout.stripe.com/c/pay/cs_1' } }));
  const k = await lagKasse(env, { pakkeId: 'ringer', nettside: 'https://dataindokalo.site' }, { fetch: hent });
  assert.deepEqual(k, { id: 'cs_1', url: 'https://checkout.stripe.com/c/pay/cs_1' });
  assert.equal(hent.kall[0].url, 'https://api.stripe.com/v1/checkout/sessions');
  assert.equal(hent.kall[0].init.headers.Authorization, 'Bearer sk_test_testnokkel');
  assert.match(hent.kall[0].init.body, /line_items%5B0%5D%5Bprice%5D=price_ringer000001/);
  const feil = fakeFetch(() => ({ status: 400, body: { error: { code: 'resource_missing' } } }));
  await assert.rejects(() => lagKasse(env, { pakkeId: 'ringer', nettside: 'https://dataindokalo.site' }, { fetch: feil }), (e) => e instanceof StripeFeil && e.kode === 'resource_missing' && !/sk_test/.test(e.message));
  await assert.rejects(() => lagKasse({ ...env, STRIPE_SECRET_KEY: '' }, { pakkeId: 'ringer', nettside: 'https://dataindokalo.site' }, { fetch: hent }), /ikke satt opp/);
});

test('lese hendelser: kasse, faktura, abonnement', () => {
  const k = lesKasseFerdig(KASSE_OBJEKT);
  assert.equal(k.epost, 'post@firma.eksempel');
  assert.equal(k.firma, 'Bergen Snekkerservice AS');
  assert.equal(k.kontakt, 'Kari');
  assert.equal(k.orgnr, '987654321MVA');
  assert.equal(k.telefon, '+4791234567');
  assert.equal(k.pakke, 'agent');
  const f = lesFaktura(FAKTURA_OBJEKT);
  assert.equal(f.belopOre, 249000);
  assert.equal(f.periodeFra, '2026-12-01T10:00:00.000Z');
  assert.equal(f.lenke, 'https://invoice.stripe.com/i/test1');
  assert.equal(lesFaktura({ ...FAKTURA_OBJEKT, subscription: null, parent: { subscription_details: { subscription: 'sub_ny' } } }).abonnementId, 'sub_ny');
  assert.equal(lesFaktura({ hosted_invoice_url: 'http://x' }).lenke, '');
  const a = lesAbonnement({ id: 'sub_1', customer: { id: 'cus_1' }, status: 'active', items: { data: [{ current_period_end: 1798711200 }] } });
  assert.equal(a.stripeKundeId, 'cus_1');
  assert.equal(a.periodeTil, '2026-12-31T10:00:00.000Z');
  assert.equal(erHending({ id: 'evt_1', type: 'x', data: { object: {} } }), true);
  assert.equal(erHending({ id: 'x', type: 'x', data: { object: {} } }), false);
});

async function nyKunde(env, hent, ekstra = {}) {
  return behandleHending(env, stripeHending('checkout.session.completed', { ...KASSE_OBJEKT, ...ekstra }), { naMs: NA, fetch: hent });
}

test('checkout.session.completed: ny kunde, velkomst-e-post med oppsett-lenke, beskjed til Sondre, idempotent', async () => {
  const env = await lagMiljo({ VARSEL_EPOST: 'sondre@eksempel.no' });
  const hent = fakeFetch(() => ({ status: 201, body: {} }));
  const r = await nyKunde(env, hent);
  assert.equal(r.handling, 'ny_kunde');
  const [k] = await rader(env, 'SELECT * FROM kunde');
  assert.equal(k.firma, 'Bergen Snekkerservice AS');
  assert.equal(k.kontakt, 'Kari');
  assert.equal(k.epost, 'post@firma.eksempel');
  assert.equal(k.pakke, 'agent');
  assert.equal(k.status, 'ny');
  assert.equal(k.stripe_abonnement_id, 'sub_test1');
  assert.match(k.kode, /^[a-z0-9]{24}$/);
  const ut = await rader(env, 'SELECT til, emne, tekst, status FROM utboks ORDER BY opprettet');
  assert.equal(ut.length, 2);
  assert.equal(ut[0].til, 'post@firma.eksempel');
  assert.match(ut[0].emne, /^Velkommen til Kontorpakken/);
  assert.match(ut[0].tekst, new RegExp(`https://dataindokalo.site/oppsett.html\\?kode=${k.kode}`));
  assert.equal(ut[0].status, 'sendt');
  assert.equal(ut[1].til, 'sondre@eksempel.no');
  assert.match(ut[1].emne, /Ny kunde: Bergen Snekkerservice AS/);
  assert.deepEqual(await nyKunde(env, hent), { handling: 'gjentatt' }, 'samme hendelse igjen');
  const r3 = await behandleHending(env, stripeHending('checkout.session.completed', KASSE_OBJEKT, 'evt_test0002'), { naMs: NA, fetch: hent });
  assert.deepEqual(r3, { handling: 'gjentatt' }, 'samme økt med ny hendelse-id');
  assert.equal((await rader(env, 'SELECT id FROM kunde')).length, 1);
  for (const u of ut) assert.doesNotMatch(u.tekst, NYNORSK);
});

test('checkout.session.completed: ikke Kontorpakken eller ikke betalt -> ignorert, ingen kunde', async () => {
  const env = await lagMiljo();
  const hent = fakeFetch();
  assert.equal((await nyKunde(env, hent, { metadata: { qat20_plan: 'liten' } })).grunn, 'ikke_kontorpakken');
  assert.equal((await behandleHending(env, stripeHending('checkout.session.completed', { ...KASSE_OBJEKT, payment_status: 'unpaid' }, 'evt_2'), { naMs: NA, fetch: hent })).grunn, 'ikke_betalt');
  assert.equal((await behandleHending(env, stripeHending('checkout.session.completed', { ...KASSE_OBJEKT, metadata: { produkt: 'kontorpakken', pakke: 'gull' } }, 'evt_3'), { naMs: NA, fetch: hent })).grunn, 'ukjent_pakke');
  assert.equal((await rader(env, 'SELECT id FROM kunde')).length, 0);
  assert.equal(hent.kall.length, 0);
});

test('invoice.paid: betaling lagres, kvittering sendes, 0 kr og ukjent kunde ignoreres, samme faktura to ganger', async () => {
  const env = await lagMiljo();
  const hent = fakeFetch(() => ({ status: 201, body: {} }));
  await nyKunde(env, hent);
  const r = await behandleHending(env, stripeHending('invoice.paid', FAKTURA_OBJEKT, 'evt_f1'), { naMs: NA, fetch: hent });
  assert.equal(r.handling, 'kvittering');
  const [b] = await rader(env, 'SELECT * FROM betaling');
  assert.equal(b.belop_ore, 249000);
  assert.equal(b.nummer, 'KP-0001');
  const [k] = await rader(env, 'SELECT periode_til FROM kunde');
  assert.equal(k.periode_til, '2027-01-01T10:00:00.000Z');
  const ut = await rader(env, "SELECT emne, tekst FROM utboks WHERE emne LIKE 'Kvittering%'");
  assert.equal(ut.length, 1);
  assert.match(ut[0].emne, /2 490 kr \(KP-0001\)/);
  assert.match(ut[0].tekst, /pakken Kontoragenten/);
  assert.equal((await behandleHending(env, stripeHending('invoice.paid', FAKTURA_OBJEKT, 'evt_f2'), { naMs: NA, fetch: hent })).handling, 'gjentatt');
  assert.equal((await behandleHending(env, stripeHending('invoice.paid', { ...FAKTURA_OBJEKT, id: 'in_0', amount_paid: 0 }, 'evt_f3'), { naMs: NA, fetch: hent })).grunn, 'null_belop');
  assert.equal((await behandleHending(env, stripeHending('invoice.paid', { ...FAKTURA_OBJEKT, id: 'in_9', customer: 'cus_ukjent', subscription: 'sub_ukjent' }, 'evt_f4'), { naMs: NA, fetch: hent })).grunn, 'ukjent_kunde');
});

test('betaling feilet, abonnement oppdatert og avsluttet', async () => {
  const env = await lagMiljo({ VARSEL_EPOST: 'sondre@eksempel.no' });
  const hent = fakeFetch(() => ({ status: 201, body: {} }));
  await nyKunde(env, hent);
  const r1 = await behandleHending(env, stripeHending('invoice.payment_failed', { ...FAKTURA_OBJEKT, amount_paid: 0, next_payment_attempt: 1796464800 }, 'evt_p1'), { naMs: NA, fetch: hent });
  assert.equal(r1.handling, 'betaling_feilet');
  assert.equal((await rader(env, 'SELECT status FROM kunde'))[0].status, 'betaling_feilet');
  assert.match((await rader(env, "SELECT tekst FROM utboks WHERE emne LIKE 'Betalingen gikk ikke%'"))[0].tekst, /5\. desember 2026/);
  const r2 = await behandleHending(env, stripeHending('customer.subscription.updated', { id: 'sub_test1', customer: 'cus_test1', status: 'active', current_period_end: 1801389600 }, 'evt_s1'), { naMs: NA, fetch: hent });
  assert.equal(r2.handling, 'oppdatert');
  let [k] = await rader(env, 'SELECT status, periode_til FROM kunde');
  assert.equal(k.status, 'ny', 'tilbake fra betaling_feilet, oppsett ikke sendt');
  assert.equal(k.periode_til, '2027-01-31T10:00:00.000Z');
  const r3 = await behandleHending(env, stripeHending('customer.subscription.deleted', { id: 'sub_test1', customer: 'cus_test1', status: 'canceled' }, 'evt_s2'), { naMs: NA, fetch: hent });
  assert.equal(r3.handling, 'stoppet');
  [k] = await rader(env, 'SELECT status FROM kunde');
  assert.equal(k.status, 'stoppet');
  assert.equal((await rader(env, "SELECT id FROM utboks WHERE emne LIKE 'Abonnementet er avsluttet%'")).length, 1);
  assert.equal((await behandleHending(env, stripeHending('customer.subscription.deleted', { id: 'sub_test1', customer: 'cus_test1', status: 'canceled' }, 'evt_s3'), { naMs: NA, fetch: hent })).handling, 'oppdatert', 'alt stoppet: ingen ny e-post');
  assert.equal((await rader(env, "SELECT id FROM utboks WHERE emne LIKE 'Abonnementet er avsluttet%'")).length, 1);
  assert.equal((await behandleHending(env, stripeHending('charge.refunded', { id: 'ch_1' }, 'evt_x'), { naMs: NA, fetch: hent })).grunn, 'ukjent_type');
});
