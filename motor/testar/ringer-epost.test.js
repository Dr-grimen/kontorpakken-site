// Ringeren for kundene og E-postsvareren: moduler og endepunkter.
import test from 'node:test';
import assert from 'node:assert/strict';
import { byggRingerAgent, byggRingerGrunntekst, lesRingingInn, lesRingerResultatInn, sorgForRingerAgent, ringOppKunde, manglerRinger } from '../kjerne/ringer.js';
import { lesInnkommende, byggMeldinger, lagUtkast, epostAdresse, hentKundeForAdresse, nyEpostKode } from '../kjerne/epostsvar.js';
import { utkastEpost, ringingUtfallEpost, klarEpost } from '../kjerne/epostmalar.js';
import { behandleHending } from '../kjerne/stripe.js';
import { hentRingingar, leggTilRinging } from '../functions/api/oversyn/ringing.js';
import { ringForKunde } from '../functions/api/oversyn/ringing/[id]/ring.js';
import { taImotRingerResultat } from '../functions/api/kall/ringer-resultat.js';
import { taImotEpost } from '../functions/api/kall/epost-inn.js';
import { endreKunde } from '../functions/api/oversyn/kunde/[id].js';
import { sendOppsett } from '../functions/api/oppsett.js';
import { hentOversyn } from '../functions/api/oversyn/index.js';
import { lagMiljo, kall, innlogget, fakeFetch, rader, NA, stripeHending, KASSE_OBJEKT, NYNORSK } from './_hjelp.mjs';

const brevoOk = () => fakeFetch(() => ({ status: 201, body: {} }));
const OPPSETT = { kontakt: 'Kari', jobb: 'Minne kundene om timer dagen før, og følge opp tilbud.', om: 'Bergen Snekkerservice: bad, kjøkken, terrasser. Befaring er gratis. Priser fra 650 kr/time.', apningstider: 'Man–fre 07–16', beskjedTil: 'beskjed@firma.eksempel', telefon: '55 00 12 34' };

async function kundeKlar(env, hent, { pakke = 'begge' } = {}) {
  await behandleHending(env, stripeHending('checkout.session.completed', { ...KASSE_OBJEKT, metadata: { produkt: 'kontorpakken', pakke } }), { naMs: NA, fetch: hent });
  const [k] = await rader(env, 'SELECT * FROM kunde');
  await kall(sendOppsett, '/api/oppsett', env, { origin: 'https://dataindokalo.site', metode: 'POST', kropp: { kode: k.kode, ...OPPSETT }, fetch: hent });
  const kake = await innlogget(env);
  return { kunde: (await rader(env, 'SELECT * FROM kunde'))[0], kake };
}

const elFetch = (ekstra = () => null) => fakeFetch((url, init) => {
  const e = ekstra(url, init);
  if (e) return e;
  if (url.includes('/v1/convai/agents/create')) return { status: 200, body: { agent_id: 'agent_kunde1' } };
  if (url.includes('/v1/convai/sip-trunk/outbound-call')) return { status: 200, body: { success: true, conversation_id: 'conv_k1' } };
  if (url.includes('api.brevo.com')) return { status: 201, body: {} };
  return { status: 200, body: {} };
});

test('Ringeren: agenten bygges fra oppsettet, bokmål, sier at den er en KI, uten salgsprat', () => {
  const kunde = { id: 'k1', firma: 'Bergen Snekkerservice AS' };
  const a = byggRingerAgent({ ELEVENLABS_RINGER_VERKTOY_ID: 'tool_r1', ELEVENLABS_STEMME: 'EpYEY8MWJrUGskHBoNMA' }, kunde, OPPSETT);
  assert.equal(a.name, 'Kontorpakken – Ringeren – Bergen Snekkerservice AS');
  assert.match(a.conversation_config.agent.first_message, /KI-assistenten til Bergen Snekkerservice AS\. Jeg er en KI/);
  assert.match(a.conversation_config.agent.first_message, /\{\{grunn\}\}/);
  assert.deepEqual(a.conversation_config.agent.prompt.tool_ids, ['tool_r1']);
  const t = byggRingerGrunntekst(kunde, OPPSETT);
  assert.match(t, /Befaring er gratis/);
  assert.match(t, /\{\{navn\}\}/);
  assert.doesNotMatch(t, /Kontorpakken|dataindokalo|1 490/);
  assert.doesNotMatch(t, NYNORSK);
  assert.deepEqual(manglerRinger({ ELEVENLABS_API_KEY: 'x', ELEVENLABS_RINGER_VERKTOY_ID: '', ELEVENLABS_UTRINGING_NUMMER_ID: 'phnum_1' }), ['ELEVENLABS_RINGER_VERKTOY_ID']);
  assert.deepEqual(lesRingingInn({ telefon: '91 23 45 67', navn: ' Ola ', grunn: 'minne om time i morgen kl 9' }), { ok: true, verdier: { til: '+4791234567', navn: 'Ola', grunn: 'minne om time i morgen kl 9' } });
  assert.equal(lesRingingInn({ telefon: '1', grunn: '' }).ok, false);
  assert.deepEqual(lesRingerResultatInn({ resultat: 'bekreftet', notat: 'Kommer kl 9' }), { resultat: 'bekreftet', notat: 'Kommer kl 9' });
  assert.equal(lesRingerResultatInn({ resultat: 'tull' }).resultat, 'ukjent');
});

test('kunde «Klar» med Begge: Ringer-agent lages hos ElevenLabs, e-postadresse lages, begge står i klar-e-posten', async () => {
  const env = await lagMiljo({ ELEVENLABS_RINGER_VERKTOY_ID: 'tool_r1' });
  const hent = elFetch();
  const { kunde, kake } = await kundeKlar(env, hent);
  const r = await kall(endreKunde, `/api/oversyn/kunde/${kunde.id}`, env, { kake, params: { id: kunde.id }, metode: 'POST', kropp: { status: 'aktiv', instruks: 'Send lista hver morgen.' }, fetch: hent });
  assert.equal(r.svar.status, 200, JSON.stringify(r.data));
  const [k] = await rader(env, 'SELECT agent_id, epost_kode, status FROM kunde');
  assert.equal(k.agent_id, 'agent_kunde1');
  assert.match(k.epost_kode, /^[a-z0-9]{10}$/);
  assert.equal(k.status, 'aktiv');
  const opprett = hent.kall.find((x) => x.url.includes('/v1/convai/agents/create'));
  assert.ok(opprett, 'agenten ble laget');
  assert.match(JSON.parse(opprett.init.body).name, /Ringeren – Bergen Snekkerservice AS/);
  const [klar] = await rader(env, "SELECT tekst FROM utboks WHERE emne LIKE 'Begge er klar%'");
  assert.match(klar.tekst, new RegExp(`svar-${k.epost_kode}@svar\\.dataindokalo\\.site`));
  assert.match(klar.tekst, /Send lista hver morgen\./);
  // på nytt: agenten oppdateres (PATCH), ikke laget igjen
  const r2 = await kall(endreKunde, `/api/oversyn/kunde/${kunde.id}`, env, { kake, params: { id: kunde.id }, metode: 'POST', kropp: { status: 'aktiv', notat: 'x' }, fetch: hent });
  assert.equal(r2.svar.status, 200);
  assert.equal(hent.kall.filter((x) => x.url.includes('/agents/create')).length, 1);
  // feil hos ElevenLabs stopper «aktiv»
  const env2 = await lagMiljo({ ELEVENLABS_RINGER_VERKTOY_ID: 'tool_r1' });
  const nede = elFetch((url) => (url.includes('/agents/create') ? { status: 500, body: {} } : null));
  const k2 = await kundeKlar(env2, nede, { pakke: 'ringer' });
  const r3 = await kall(endreKunde, `/api/oversyn/kunde/${k2.kunde.id}`, env2, { kake: k2.kake, params: { id: k2.kunde.id }, metode: 'POST', kropp: { status: 'aktiv', instruks: 'x' }, fetch: nede });
  assert.equal(r3.svar.status, 502);
  assert.equal((await rader(env2, 'SELECT status FROM kunde'))[0].status, 'oppsett_mottatt');
});

test('Ringeren: legg til, ring (bak bryteren), utfallet fra agenten gir e-post til kunden', async () => {
  const env = await lagMiljo({ UTRINGING_PA: 'ja', ELEVENLABS_RINGER_VERKTOY_ID: 'tool_r1' });
  const hent = elFetch();
  const { kunde, kake } = await kundeKlar(env, hent);
  // uten Ringeren i pakken
  const env0 = await lagMiljo({ UTRINGING_PA: 'ja', ELEVENLABS_RINGER_VERKTOY_ID: 'tool_r1' });
  const k0 = await kundeKlar(env0, elFetch(), { pakke: 'epost' });
  const nei = await kall(leggTilRinging, '/api/oversyn/ringing', env0, { kake: k0.kake, metode: 'POST', kropp: { kundeId: k0.kunde.id, telefon: '91 23 45 67', navn: 'Ola', grunn: 'x' } });
  assert.equal(nei.svar.status, 409);
  // legg til
  const lagt = await kall(leggTilRinging, '/api/oversyn/ringing', env, { kake, metode: 'POST', kropp: { kundeId: kunde.id, telefon: '91 23 45 67', navn: 'Ola Hansen', grunn: 'minne om befaring torsdag kl 10' } });
  assert.equal(lagt.svar.status, 201, JSON.stringify(lagt.data));
  const rad = lagt.data.rad;
  assert.equal(rad.firma, 'Bergen Snekkerservice AS');
  // ikke klar ennå -> 409
  const ikkeKlar = await kall(ringForKunde, `/api/oversyn/ringing/${rad.id}/ring`, env, { kake, params: { id: rad.id }, metode: 'POST', kropp: {}, fetch: hent });
  assert.equal(ikkeKlar.svar.status, 409);
  await kall(endreKunde, `/api/oversyn/kunde/${kunde.id}`, env, { kake, params: { id: kunde.id }, metode: 'POST', kropp: { status: 'aktiv', instruks: 'x' }, fetch: hent });
  // bryteren av -> 403 uten nettkall
  const av = await kall(ringForKunde, `/api/oversyn/ringing/${rad.id}/ring`, { ...env, UTRINGING_PA: 'nei' }, { kake, params: { id: rad.id }, metode: 'POST', kropp: {}, fetch: fakeFetch() });
  assert.equal(av.svar.status, 403);
  // ring
  const ok1 = await kall(ringForKunde, `/api/oversyn/ringing/${rad.id}/ring`, env, { kake, params: { id: rad.id }, metode: 'POST', kropp: {}, fetch: hent });
  assert.equal(ok1.svar.status, 200, JSON.stringify(ok1.data));
  assert.equal(ok1.data.rad.status, 'ringer');
  const kallet = hent.kall.find((x) => x.url.includes('outbound-call'));
  const kropp = JSON.parse(kallet.init.body);
  assert.equal(kropp.agent_id, 'agent_kunde1');
  assert.equal(kropp.agent_phone_number_id, 'phnum_test1');
  assert.deepEqual(kropp.conversation_initiation_client_data.dynamic_variables, { ringing_id: rad.id, navn: 'Ola Hansen', grunn: 'minne om befaring torsdag kl 10' });
  // utfallet fra agenten
  const res = await kall(taImotRingerResultat, '/api/kall/ringer-resultat', env, { metode: 'POST', origin: '', hoder: { Authorization: 'Bearer kall-testnokkel-123' }, kropp: { ringing_id: rad.id, samtale_id: 'conv_k1', resultat: 'bekreftet', notat: 'Kommer kl 10, spurte om parkering' }, fetch: hent });
  assert.equal(res.svar.status, 200, JSON.stringify(res.data));
  const [r] = await rader(env, 'SELECT resultat, notat, epost_sendt FROM ringing');
  assert.equal(r.resultat, 'bekreftet');
  assert.ok(r.epost_sendt);
  const [e] = await rader(env, "SELECT til, emne, tekst FROM utboks WHERE emne LIKE 'Ringeren:%'");
  assert.equal(e.til, 'beskjed@firma.eksempel');
  assert.match(e.emne, /Ringeren: Ola Hansen – Bekreftet/);
  assert.match(e.tekst, /Kommer kl 10, spurte om parkering/);
  assert.doesNotMatch(e.tekst, NYNORSK);
  const uten = await kall(taImotRingerResultat, '/api/kall/ringer-resultat', env, { metode: 'POST', origin: '', kropp: { ringing_id: rad.id, resultat: 'bekreftet' } });
  assert.equal(uten.svar.status, 401);
  const liste = await kall(hentRingingar, '/api/oversyn/ringing', env, { kake });
  assert.equal(liste.data.liste[0].resultat, 'bekreftet');
  const ov = await kall(hentOversyn, '/api/oversyn', env, { kake, fetch: hent });
  assert.equal(ov.data.ringing.liste.length, 1);
  assert.match(ov.data.kunder[0].epostAdresse, /^svar-[a-z0-9]{10}@svar\.dataindokalo\.site$/);
});

test('E-postsvareren: innkommende e-post gir utkast til kunden', async () => {
  const env = await lagMiljo({ ELEVENLABS_RINGER_VERKTOY_ID: 'tool_r1' });
  const hent = elFetch();
  const { kunde, kake } = await kundeKlar(env, hent, { pakke: 'epost' });
  await kall(endreKunde, `/api/oversyn/kunde/${kunde.id}`, env, { kake, params: { id: kunde.id }, metode: 'POST', kropp: { status: 'aktiv', instruks: 'Videresend e-poster.' }, fetch: hent });
  const [k] = await rader(env, 'SELECT * FROM kunde');
  const adresse = epostAdresse(env, k);
  assert.match(adresse, /^svar-[a-z0-9]{10}@svar\.dataindokalo\.site$/);
  assert.equal(await hentKundeForAdresse(env, env.DB, [adresse]).then((x) => x?.id), k.id);
  assert.equal(await hentKundeForAdresse(env, env.DB, ['svar-feilkode99@svar.dataindokalo.site']), null);
  const ai = { kall: [], async run(modell, inn) { this.kall.push({ modell, inn }); return { response: 'Hei Kari!\n\nTakk for henvendelsen. Et bad på 8 kvm koster fra 650 kr per time, og befaringen er gratis. Vi bekrefter tidspunkt så snart vi har sjekket kalenderen.\n\nVennlig hilsen\nBergen Snekkerservice AS' }; } };
  const item = { From: { Address: 'Kari@Kunde.no', Name: 'Kari Nilsen' }, To: [{ Address: adresse, Name: '' }], Recipients: [adresse], Subject: 'Pris på nytt bad', ExtractedMarkdownMessage: 'Hei! Hva koster et nytt bad på 8 kvm, og kan dere komme på befaring torsdag?', RawTextBody: 'rå' };
  const inn = lesInnkommende(item);
  assert.deepEqual(inn, { til: [adresse], fra: 'kari@kunde.no', fraNavn: 'Kari Nilsen', emne: 'Pris på nytt bad', tekst: 'Hei! Hva koster et nytt bad på 8 kvm, og kan dere komme på befaring torsdag?' });
  const meldinger = byggMeldinger(k, inn);
  assert.match(meldinger[0].content, /Befaring er gratis/);
  assert.match(meldinger[0].content, /Lov ingenting/);
  assert.match(meldinger[1].content, /Kari Nilsen <kari@kunde.no>/);
  assert.doesNotMatch(meldinger[0].content, NYNORSK);
  const utkast = await lagUtkast({ ...env, AI: ai }, k, inn);
  assert.match(utkast, /^Hei Kari!/);
  // endepunktet
  const feilNokkel = await kall(taImotEpost, '/api/kall/epost-inn?n=feil', { ...env, AI: ai }, { metode: 'POST', origin: '', kropp: { items: [item] }, fetch: hent });
  assert.equal(feilNokkel.svar.status, 401);
  const ok1 = await kall(taImotEpost, '/api/kall/epost-inn?n=kall-testnokkel-123', { ...env, AI: ai }, { metode: 'POST', origin: '', kropp: { items: [item, { From: { Address: 'x@y.no' }, To: [{ Address: 'svar-ukjent0000@svar.dataindokalo.site' }], Subject: 'x', RawTextBody: 'x' }] }, fetch: hent });
  assert.equal(ok1.svar.status, 200, JSON.stringify(ok1.data));
  assert.deepEqual(ok1.data.behandlet.map((b) => b.handling), ['utkast_sendt', 'ukjent_adresse']);
  const [e] = await rader(env, "SELECT til, emne, tekst FROM utboks WHERE emne LIKE 'Utkast til svar%'");
  assert.equal(e.til, 'beskjed@firma.eksempel');
  assert.equal(e.emne, 'Utkast til svar: Pris på nytt bad');
  assert.match(e.tekst, /Utkast: Hei Kari!/);
  assert.match(e.tekst, /Den opprinnelige e-posten: Hei! Hva koster/);
  const [lagret] = await rader(env, 'SELECT status, utkast, fra FROM epostsvar');
  assert.equal(lagret.status, 'utkast_sendt');
  assert.equal(lagret.fra, 'kari@kunde.no');
  // KI nede -> feil lagres, 200 til Brevo
  const nede = await kall(taImotEpost, '/api/kall/epost-inn?n=kall-testnokkel-123', { ...env, AI: { run: async () => { throw new Error('nede'); } } }, { metode: 'POST', origin: '', kropp: { items: [item] }, fetch: hent });
  assert.equal(nede.svar.status, 200);
  assert.equal(nede.data.behandlet[0].handling, 'ki_feil');
  assert.equal((await rader(env, "SELECT id FROM epostsvar WHERE status = 'feil'")).length, 1);
  const ov = await kall(hentOversyn, '/api/oversyn', env, { kake, fetch: hent });
  assert.equal(ov.data.epostsvar.length, 2);
  // malene
  for (const m of [utkastEpost({ firma: 'X', fra: 'a@b.no', emne: 'E', utkast: 'U', original: 'O' }), ringingUtfallEpost({ firma: 'X', navn: 'Ola', resultatTekst: 'Bekreftet' }), klarEpost({ firma: 'X', instruks: 'i', epostAdresse: 'svar-a@svar.dataindokalo.site' })]) assert.doesNotMatch(m.tekst, NYNORSK);
  assert.equal(nyEpostKode().length, 10);
});
