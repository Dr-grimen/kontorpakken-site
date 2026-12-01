import test from 'node:test';
import assert from 'node:assert/strict';
import { startBestilling } from '../functions/api/bestill.js';
import { taImotWebhook } from '../functions/api/stripe/webhook.js';
import { hentOppsett, sendOppsett, lesOppsettInn } from '../functions/api/oppsett.js';
import { loggInn } from '../functions/api/logg-inn.js';
import { loggUt } from '../functions/api/logg-ut.js';
import { hentOversyn } from '../functions/api/oversyn/index.js';
import { endreKunde } from '../functions/api/oversyn/kunde/[id].js';
import { sendPaNytt } from '../functions/api/oversyn/epost/[id]/send.js';
import { hentUtringingar, leggTil } from '../functions/api/oversyn/utringing.js';
import { ringUt } from '../functions/api/oversyn/utringing/[id]/ring.js';
import { sendPitch } from '../functions/api/oversyn/utringing/[id]/epost.js';
import { taImotResultat } from '../functions/api/kall/utringing-resultat.js';
import { behandleHending } from '../kjerne/stripe.js';
import { lagMiljo, kall, innlogget, fakeFetch, rader, NA, PASSORD, stripeHending, signertWebhook, KASSE_OBJEKT, NYNORSK } from './_hjelp.mjs';

const brevoOk = () => fakeFetch(() => ({ status: 201, body: {} }));

test('bestill: 303 til Stripe, ukjent pakke til prisene, feil hos Stripe til feilsiden', async () => {
  const env = await lagMiljo();
  const hent = fakeFetch(() => ({ status: 200, body: { id: 'cs_1', url: 'https://checkout.stripe.com/c/pay/cs_1' } }));
  const { svar } = await kall(startBestilling, '/api/bestill?pakke=begge', env, { fetch: hent });
  assert.equal(svar.status, 303);
  assert.equal(svar.headers.get('Location'), 'https://checkout.stripe.com/c/pay/cs_1');
  assert.match(hent.kall[0].init.body, /price_begge0000001/);
  const u = await kall(startBestilling, '/api/bestill?pakke=gull', env, { fetch: hent });
  assert.equal(u.svar.headers.get('Location'), 'https://dataindokalo.site/#priser');
  const f = await kall(startBestilling, '/api/bestill?pakke=ringer', env, { fetch: fakeFetch(() => ({ status: 500, body: {} })) });
  assert.equal(f.svar.headers.get('Location'), 'https://dataindokalo.site/bestill-feil.html');
  const n = await kall(startBestilling, '/api/bestill?pakke=ringer', { ...env, STRIPE_SECRET_KEY: '' }, { fetch: hent });
  assert.equal(n.svar.headers.get('Location'), 'https://dataindokalo.site/bestill-feil.html');
});

test('webhook: uten hemmelighet 503, feil signatur 400, riktig signatur -> ny kunde', async () => {
  const env = await lagMiljo();
  const hent = brevoOk();
  const h = stripeHending('checkout.session.completed', KASSE_OBJEKT);
  const uten = await kall(taImotWebhook, '/api/stripe/webhook', { ...env, STRIPE_WEBHOOK_SECRET: '' }, await signertWebhook(env, h));
  assert.equal(uten.svar.status, 503);
  const feil = await kall(taImotWebhook, '/api/stripe/webhook', env, await signertWebhook(env, h, { hemmelighet: 'whsec_feil' }));
  assert.equal(feil.svar.status, 400);
  assert.equal(feil.data.feil.kode, 'ugyldig_signatur');
  const gammel = await kall(taImotWebhook, '/api/stripe/webhook', env, await signertWebhook(env, h, { na: NA - 600_000 }));
  assert.equal(gammel.data.feil.kode, 'for_gammel');
  const ok = await kall(taImotWebhook, '/api/stripe/webhook', env, { ...(await signertWebhook(env, h)), fetch: hent });
  assert.equal(ok.svar.status, 200, JSON.stringify(ok.data));
  assert.equal(ok.data.handling, 'ny_kunde');
  assert.equal((await rader(env, 'SELECT id FROM kunde')).length, 1);
  const annen = await kall(taImotWebhook, '/api/stripe/webhook', env, await signertWebhook(env, stripeHending('charge.succeeded', { id: 'ch_1' }, 'evt_c1')));
  assert.equal(annen.data.handling, 'ignorert');
  const tull = await kall(taImotWebhook, '/api/stripe/webhook', env, await signertWebhook(env, { hei: 1 }));
  assert.equal(tull.svar.status, 400);
});

async function kundeMedKode(env, hent) {
  await behandleHending(env, stripeHending('checkout.session.completed', KASSE_OBJEKT), { naMs: NA, fetch: hent });
  const [k] = await rader(env, 'SELECT * FROM kunde');
  return k;
}

const OPPSETT = Object.freeze({
  kontakt: 'Kari Nordmann',
  jobb: 'Ringe kunder som har fått tilbud, og høre om de vil gå videre.',
  om: 'Snekker. Bad, kjøkken og terrasser. Befaring er gratis.',
  apningstider: 'Mandag–fredag 07–16',
  beskjedTil: 'Post@Firma.Eksempel',
  telefon: '55 00 12 34',
  adresse: 'Storgata 1, Bergen',
  annet: '',
});

test('oppsett: CORS bare for nettsiden, ukjent kode 404, feil felt 400, så lagret med e-poster', async () => {
  const env = await lagMiljo({ VARSEL_EPOST: 'sondre@eksempel.no' });
  const hent = brevoOk();
  const k = await kundeMedKode(env, hent);
  const fraNettsiden = { origin: 'https://dataindokalo.site' };
  const ukjent = await kall(hentOppsett, '/api/oppsett?kode=abcdefghijklmnopqrstuvwx', env, fraNettsiden);
  assert.equal(ukjent.svar.status, 404);
  assert.equal(ukjent.svar.headers.get('Access-Control-Allow-Origin'), 'https://dataindokalo.site');
  const fremmed = await kall(hentOppsett, `/api/oppsett?kode=${k.kode}`, env, { origin: 'https://ond.eksempel' });
  assert.equal(fremmed.svar.status, 403);
  assert.equal(fremmed.svar.headers.get('Access-Control-Allow-Origin'), null);
  const hent1 = await kall(hentOppsett, `/api/oppsett?kode=${k.kode}`, env, fraNettsiden);
  assert.equal(hent1.svar.status, 200);
  assert.equal(hent1.data.kunde.firma, 'Bergen Snekkerservice AS');
  assert.equal(hent1.data.kunde.pakke, 'E-postsvareren');
  assert.equal(hent1.data.kunde.oppsett, null);

  const feil = await kall(sendOppsett, '/api/oppsett', env, { ...fraNettsiden, metode: 'POST', kropp: { kode: k.kode, jobb: '', om: 'x', beskjedTil: 'tull', telefon: '1' }, fetch: hent });
  assert.equal(feil.svar.status, 400);
  assert.deepEqual(Object.keys(feil.data.feil.felt).sort(), ['beskjedTil', 'jobb', 'telefon']);
  const utenTelefon = lesOppsettInn({ ...OPPSETT, telefon: '' });
  assert.equal(utenTelefon.ok, true, 'telefon er valgfritt');
  for (const t of Object.values(feil.data.feil.felt)) assert.doesNotMatch(t, NYNORSK);

  const ok = await kall(sendOppsett, '/api/oppsett', env, { ...fraNettsiden, metode: 'POST', kropp: { kode: k.kode, ...OPPSETT }, fetch: hent });
  assert.equal(ok.svar.status, 200, JSON.stringify(ok.data));
  assert.deepEqual(ok.data, { ok: true, status: 'oppsett_mottatt', forsteGang: true });
  const [k2] = await rader(env, 'SELECT * FROM kunde');
  assert.equal(k2.status, 'oppsett_mottatt');
  assert.equal(k2.kontakt, 'Kari Nordmann');
  const o = JSON.parse(k2.oppsett);
  assert.equal(o.telefon, '+4755001234');
  assert.equal(o.beskjedTil, 'post@firma.eksempel');
  const ut = await rader(env, 'SELECT til, emne FROM utboks ORDER BY opprettet');
  assert.ok(ut.some((u) => u.til === 'post@firma.eksempel' && /Oppsettet er mottatt/.test(u.emne)));
  assert.ok(ut.some((u) => u.til === 'sondre@eksempel.no' && /Oppsett mottatt/.test(u.emne)));
  const igjen = await kall(sendOppsett, '/api/oppsett', env, { ...fraNettsiden, metode: 'POST', kropp: { kode: k.kode, ...OPPSETT, annet: 'Ny info' }, fetch: hent });
  assert.equal(igjen.data.forsteGang, false);
  assert.equal((await rader(env, "SELECT id FROM utboks WHERE emne LIKE 'Oppsettet er mottatt%'")).length, 1, 'kunden får bare én bekreftelse');
  const hent2 = await kall(hentOppsett, `/api/oppsett?kode=${k.kode}`, env, fraNettsiden);
  assert.equal(hent2.data.kunde.oppsett.annet, 'Ny info');
  assert.equal(lesOppsettInn({ ...OPPSETT, telefon: '+47 55 00 12 34' }).verdier.telefon, '+4755001234');
});

test('innlogging: feil passord, for mange forsøk, riktig passord gir kake, utlogging', async () => {
  const env = await lagMiljo();
  const feil = await kall(loggInn, '/api/logg-inn', env, { metode: 'POST', kropp: { passord: 'feil' } });
  assert.equal(feil.svar.status, 401);
  assert.equal(feil.kake, '');
  for (let i = 0; i < 9; i++) await kall(loggInn, '/api/logg-inn', env, { metode: 'POST', kropp: { passord: 'feil' } });
  const sperret = await kall(loggInn, '/api/logg-inn', env, { metode: 'POST', kropp: { passord: PASSORD } });
  assert.equal(sperret.svar.status, 429);
  assert.ok(sperret.data.feil.ventSek > 0);
  const annen = await kall(loggInn, '/api/logg-inn', env, { metode: 'POST', kropp: { passord: PASSORD }, ip: '198.51.100.2' });
  assert.equal(annen.svar.status, 200);
  assert.match(annen.kake, /^kp_okt=\d+\.[0-9a-f]{64}$/);
  const fremmed = await kall(loggInn, '/api/logg-inn', env, { metode: 'POST', kropp: { passord: PASSORD }, origin: 'https://ond.eksempel' });
  assert.equal(fremmed.svar.status, 403);
  const uten = await kall(loggInn, '/api/logg-inn', { ...env, ADMIN_PASSORD_HASH: '' }, { metode: 'POST', kropp: { passord: PASSORD } });
  assert.equal(uten.svar.status, 503);
  const ut = await kall(loggUt, '/api/logg-ut', env, { metode: 'POST' });
  assert.match(ut.svar.headers.get('Set-Cookie'), /Max-Age=0/);
});

test('oversyn: krever innlogging; viser kunder, utboks og utringing', async () => {
  const env = await lagMiljo();
  const hent = brevoOk();
  await kundeMedKode(env, hent);
  const uten = await kall(hentOversyn, '/api/oversyn', env);
  assert.equal(uten.svar.status, 401);
  const kake = await innlogget(env);
  const { svar, data } = await kall(hentOversyn, '/api/oversyn', env, { kake, fetch: hent });
  assert.equal(svar.status, 200);
  assert.equal(data.kunder.length, 1);
  assert.equal(data.kunder[0].pakkeNavn, 'E-postsvareren');
  assert.equal(data.kunder[0].status, 'ny');
  assert.match(data.kunder[0].oppsettLenke, /^https:\/\/dataindokalo\.site\/oppsett\.html\?kode=[a-z0-9]{24}$/);
  assert.equal(data.utboks.length, 1);
  assert.equal(data.utringing.pa, false);
  assert.equal(data.epostPa, true);
  assert.equal(data.nettside, 'https://dataindokalo.site');
});

test('kunde: status aktiv med instruks sender «klar»-e-posten; velkomst på nytt; ugyldig status', async () => {
  const env = await lagMiljo();
  const hent = brevoOk();
  const k = await kundeMedKode(env, hent);
  const kake = await innlogget(env);
  const utenInstruks = await kall(endreKunde, `/api/oversyn/kunde/${k.id}`, env, { kake, params: { id: k.id }, metode: 'POST', kropp: { status: 'aktiv', kiNummer: '56 99 40 18' }, fetch: hent });
  assert.equal(utenInstruks.svar.status, 400, 'nummer uten instruks');
  const r = await kall(endreKunde, `/api/oversyn/kunde/${k.id}`, env, { kake, params: { id: k.id }, metode: 'POST', kropp: { status: 'aktiv', instruks: 'Send lista med hvem som skal ringes til hei@dataindokalo.site hver morgen.', kiNummer: '56 99 40 18', notat: 'Klar' }, fetch: hent });
  assert.equal(r.svar.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.kunde.status, 'aktiv');
  assert.equal(r.data.kunde.notat, 'Klar');
  assert.equal(r.data.sendt.sendt, true);
  const klar = await rader(env, "SELECT tekst FROM utboks WHERE emne LIKE 'E-postsvareren er klar%'");
  assert.equal(klar.length, 1);
  assert.match(klar[0].tekst, /Send lista med hvem som skal ringes/);
  assert.match(klar[0].tekst, /ringer fra 56 99 40 18/);
  const v = await kall(endreKunde, `/api/oversyn/kunde/${k.id}`, env, { kake, params: { id: k.id }, metode: 'POST', kropp: { sendIgjen: 'velkomst' }, fetch: hent });
  assert.equal(v.svar.status, 200);
  assert.equal((await rader(env, "SELECT id FROM utboks WHERE emne LIKE 'Velkommen%'")).length, 2);
  const u = await kall(endreKunde, `/api/oversyn/kunde/${k.id}`, env, { kake, params: { id: k.id }, metode: 'POST', kropp: { status: 'tull' } });
  assert.equal(u.svar.status, 400);
  const n = await kall(endreKunde, `/api/oversyn/kunde/${k.id}`, env, { kake, params: { id: k.id }, metode: 'POST', kropp: { status: 'aktiv', instruks: 'x', kiNummer: '12' } });
  assert.equal(n.svar.status, 400);
  const x = await kall(endreKunde, '/api/oversyn/kunde/finnes-ikke', env, { kake, params: { id: 'finnes-ikke' }, metode: 'POST', kropp: { status: 'aktiv' } });
  assert.equal(x.svar.status, 404);
  const uten = await kall(endreKunde, `/api/oversyn/kunde/${k.id}`, env, { params: { id: k.id }, metode: 'POST', kropp: { status: 'aktiv' } });
  assert.equal(uten.svar.status, 401);
});

test('utboks: send på nytt fra oversynet', async () => {
  const env = await lagMiljo();
  let status = 500;
  const hent = fakeFetch(() => ({ status, body: {} }));
  await kundeMedKode(env, hent);
  const [rad] = await rader(env, 'SELECT id, status FROM utboks');
  assert.equal(rad.status, 'feil');
  const kake = await innlogget(env);
  status = 201;
  const r = await kall(sendPaNytt, `/api/oversyn/epost/${rad.id}/send`, env, { kake, params: { id: rad.id }, metode: 'POST', kropp: {}, fetch: hent });
  assert.equal(r.svar.status, 200);
  assert.equal(r.data.sendt, true);
  const igjen = await kall(sendPaNytt, `/api/oversyn/epost/${rad.id}/send`, env, { kake, params: { id: rad.id }, metode: 'POST', kropp: {}, fetch: hent });
  assert.equal(igjen.svar.status, 409);
  const av = await kall(sendPaNytt, `/api/oversyn/epost/${rad.id}/send`, { ...env, EPOST_SEND_DISABLED: 'ja' }, { kake, params: { id: rad.id }, metode: 'POST', kropp: {}, fetch: hent });
  assert.equal(av.data.feil.kode, 'sending_av');
});

async function medBedrift(env, kake) {
  const r = await kall(leggTil, '/api/oversyn/utringing', env, { kake, metode: 'POST', kropp: { telefon: '55 00 12 34', firma: 'Bergen Snekkerservice AS', kontakt: 'Ole' } });
  assert.equal(r.svar.status, 201, JSON.stringify(r.data));
  return r.data.rad;
}

test('utringing: liste og legg til, bryteren av -> 403 uten nettkall', async () => {
  const env = await lagMiljo();
  const kake = await innlogget(env);
  assert.equal((await kall(hentUtringingar, '/api/oversyn/utringing', env)).svar.status, 401);
  const tom = await kall(hentUtringingar, '/api/oversyn/utringing', env, { kake });
  assert.deepEqual(tom.data, { ok: true, pa: false, mangler: [], liste: [] });
  const feil = await kall(leggTil, '/api/oversyn/utringing', env, { kake, metode: 'POST', kropp: { telefon: '12', firma: '' } });
  assert.equal(feil.svar.status, 400);
  const rad = await medBedrift(env, kake);
  assert.equal(rad.til.visning, '55 00 12 34');
  assert.equal(rad.status, 'planlagt');
  const hent = fakeFetch();
  const av = await kall(ringUt, `/api/oversyn/utringing/${rad.id}/ring`, env, { kake, params: { id: rad.id }, metode: 'POST', kropp: {}, fetch: hent });
  assert.equal(av.svar.status, 403);
  assert.equal(av.data.feil.kode, 'utringing_av');
  assert.equal(hent.kall.length, 0);
  assert.equal((await rader(env, 'SELECT status FROM utringing'))[0].status, 'planlagt');
});

test('utringing: bryteren på -> ringer, 409 mens det pågår, 503 uten oppsett, 502 ved feil, 404 ukjent', async () => {
  const env = await lagMiljo({ UTRINGING_PA: 'ja' });
  const kake = await innlogget(env);
  const rad = await medBedrift(env, kake);
  const hent = fakeFetch(() => ({ status: 200, body: { success: true, conversation_id: 'conv_1' } }));
  const ok = await kall(ringUt, `/api/oversyn/utringing/${rad.id}/ring`, env, { kake, params: { id: rad.id }, metode: 'POST', kropp: {}, fetch: hent });
  assert.equal(ok.svar.status, 200, JSON.stringify(ok.data));
  assert.equal(ok.data.rad.status, 'ringer');
  assert.equal(hent.kall.length, 1);
  const pagar = await kall(ringUt, `/api/oversyn/utringing/${rad.id}/ring`, env, { kake, params: { id: rad.id }, metode: 'POST', kropp: {}, fetch: hent });
  assert.equal(pagar.svar.status, 409);
  const mangler = await kall(ringUt, `/api/oversyn/utringing/${rad.id}/ring`, { ...env, ELEVENLABS_UTRINGING_NUMMER_ID: '' }, { kake, params: { id: rad.id }, metode: 'POST', kropp: {}, fetch: hent });
  assert.equal(mangler.svar.status, 503);
  assert.deepEqual(mangler.data.feil.mangler, ['ELEVENLABS_UTRINGING_NUMMER_ID']);
  const ukjent = await kall(ringUt, '/api/oversyn/utringing/x/ring', env, { kake, params: { id: 'x' }, metode: 'POST', kropp: {}, fetch: hent });
  assert.equal(ukjent.svar.status, 404);
  const rad2 = await medBedrift(env, kake);
  const nede = await kall(ringUt, `/api/oversyn/utringing/${rad2.id}/ring`, env, { kake, params: { id: rad2.id }, metode: 'POST', kropp: {}, fetch: fakeFetch(() => ({ status: 500, body: {} })) });
  assert.equal(nede.svar.status, 502);
  assert.equal(nede.data.feil.rad.status, 'feil');
});

test('utringing: utfallet fra Erik, så e-posten med lenke', async () => {
  const env = await lagMiljo({ UTRINGING_PA: 'ja' });
  const kake = await innlogget(env);
  const rad = await medBedrift(env, kake);
  await kall(ringUt, `/api/oversyn/utringing/${rad.id}/ring`, env, { kake, params: { id: rad.id }, metode: 'POST', kropp: {}, fetch: fakeFetch(() => ({ status: 200, body: { success: true, conversation_id: 'conv_1' } })) });
  const uten = await kall(taImotResultat, '/api/kall/utringing-resultat', env, { metode: 'POST', kropp: { utringing_id: rad.id, resultat: 'interessert' }, origin: '' });
  assert.equal(uten.svar.status, 401);
  const hoder = { Authorization: 'Bearer kall-testnokkel-123' };
  const r = await kall(taImotResultat, '/api/kall/utringing-resultat', env, { metode: 'POST', hoder, origin: '', kropp: { samtale_id: 'conv_1', resultat: 'interessert', onsker: 'lenke', epost: 'Post@Firma.Eksempel', notat: 'Vil ha lenke' } });
  assert.equal(r.svar.status, 200, JSON.stringify(r.data));
  assert.match(r.data.melding, /e-posten med lenken/);
  const liste = await kall(hentUtringingar, '/api/oversyn/utringing', env, { kake });
  assert.equal(liste.data.liste[0].epost, 'post@firma.eksempel');
  assert.equal(liste.data.liste[0].resultat, 'interessert');
  const ukjent = await kall(taImotResultat, '/api/kall/utringing-resultat', env, { metode: 'POST', hoder, origin: '', kropp: { utringing_id: 'nei', resultat: 'ukjent' } });
  assert.equal(ukjent.svar.status, 404);
  const hent = brevoOk();
  const e = await kall(sendPitch, `/api/oversyn/utringing/${rad.id}/epost`, env, { kake, params: { id: rad.id }, metode: 'POST', kropp: {}, fetch: hent });
  assert.equal(e.svar.status, 200, JSON.stringify(e.data));
  assert.equal(e.data.sendt, true);
  assert.ok(e.data.rad.epostSendt);
  const ut = await rader(env, 'SELECT til, emne, tekst FROM utboks');
  assert.equal(ut[0].til, 'post@firma.eksempel');
  assert.match(ut[0].emne, /KI-ansatte vi snakket om – Bergen Snekkerservice AS/);
  assert.match(ut[0].tekst, /Hei, Ole!/);
  const rad2 = await medBedrift(env, kake);
  const ingen = await kall(sendPitch, `/api/oversyn/utringing/${rad2.id}/epost`, env, { kake, params: { id: rad2.id }, metode: 'POST', kropp: {}, fetch: hent });
  assert.equal(ingen.svar.status, 409);
});
