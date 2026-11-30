import test from 'node:test';
import assert from 'node:assert/strict';
import {
  lesUtringingInn, lesResultatInn, byggSalsAgent, byggSalsGrunntekst, manglerUtringing, utringingErPa, ringOpp, lukkGamleSamtaler,
  setningNyUtringing, setningOppdaterUtringing, utringingUt, hentUtringing, HILSEN, SJEKK_ETTER_SEK, SAMTALETAK_SEK,
} from '../kjerne/utringing.js';
import { lagMiljo, fakeFetch, rader, NA, NYNORSK } from './_hjelp.mjs';

test('bryter og oppsett', async () => {
  const env = await lagMiljo();
  assert.equal(utringingErPa(env), false);
  assert.equal(utringingErPa({ ...env, UTRINGING_PA: 'ja' }), true);
  assert.deepEqual(manglerUtringing(env), []);
  assert.deepEqual(manglerUtringing({ ...env, ELEVENLABS_API_KEY: '', ELEVENLABS_UTRINGING_NUMMER_ID: '' }), ['ELEVENLABS_API_KEY', 'ELEVENLABS_UTRINGING_NUMMER_ID']);
});

test('agenten: Erik sier han er en KI, bokmål, verktøyet med, korte samtaler, én om gangen', async () => {
  const env = await lagMiljo();
  const a = byggSalsAgent(env);
  assert.equal(a.name, 'Kontorpakken – Erik');
  assert.match(a.conversation_config.agent.first_message, /Jeg er en KI-assistent/);
  assert.deepEqual(a.conversation_config.agent.prompt.tool_ids, ['tool_test1']);
  assert.equal(a.conversation_config.agent.prompt.llm, 'gemini-2.5-flash');
  assert.equal(a.conversation_config.conversation.max_duration_seconds, SAMTALETAK_SEK);
  assert.equal(a.platform_settings.call_limits.agent_concurrency_limit, 1);
  assert.equal(a.platform_settings.privacy.record_voice, false);
  assert.equal(a.conversation_config.tts.voice_id, 'EpYEY8MWJrUGskHBoNMA');
  const tekst = byggSalsGrunntekst();
  assert.doesNotMatch(tekst, NYNORSK);
  assert.doesNotMatch(tekst, /qat20/i);
  assert.match(tekst, /dataindokalo\.site/);
  assert.match(tekst, /1 490 kroner/);
  assert.doesNotMatch(tekst, /telefonsvarer/i);
  assert.match(tekst, /\{\{firma\}\}/);
  assert.doesNotMatch(HILSEN, NYNORSK);
  assert.equal('tool_ids' in byggSalsAgent({ ...env, ELEVENLABS_UTRINGING_VERKTOY_ID: '' }).conversation_config.agent.prompt, false);
});

test('lese inn: bedrift og utfall', () => {
  assert.deepEqual(lesUtringingInn({ telefon: '55 00 12 34', firma: '  Bergen   Snekker ', kontakt: 'Ole' }), { ok: true, verdier: { til: '+4755001234', firma: 'Bergen Snekker', kontakt: 'Ole' } });
  const f = lesUtringingInn({ telefon: '123', firma: '' });
  assert.equal(f.ok, false);
  assert.ok(f.felt.telefon && f.felt.firma);
  assert.deepEqual(lesResultatInn({ resultat: 'interessert', onsker: 'lenke', epost: ' Post@Firma.NO ', notat: 'x'.repeat(300) }), { resultat: 'interessert', onsker: 'lenke', notat: 'x'.repeat(200), epost: 'post@firma.no' });
  assert.deepEqual(lesResultatInn({ resultat: 'tull', epost: 'ikke-epost' }), { resultat: 'ukjent', onsker: '', notat: '', epost: '' });
});

test('ringOpp: kaller ElevenLabs med agent, nummer og variabler; feil blir pene', async () => {
  const env = await lagMiljo({ UTRINGING_PA: 'ja' });
  const rad = { id: 'u1', til: '+4755001234', firma: 'X AS', kontakt: 'Ole' };
  const hent = fakeFetch(() => ({ status: 200, body: { success: true, conversation_id: 'conv_1' } }));
  const r = await ringOpp(env, rad, { fetch: hent });
  assert.deepEqual(r, { ok: true, samtaleId: 'conv_1' });
  assert.equal(hent.kall[0].url, 'https://api.elevenlabs.io/v1/convai/sip-trunk/outbound-call');
  assert.equal(hent.kall[0].init.headers['xi-api-key'], 'el-testnokkel');
  const kropp = JSON.parse(hent.kall[0].init.body);
  assert.equal(kropp.agent_id, 'agent_test1');
  assert.equal(kropp.agent_phone_number_id, 'phnum_test1');
  assert.equal(kropp.to_number, '+4755001234');
  assert.deepEqual(kropp.conversation_initiation_client_data.dynamic_variables, { utringing_id: 'u1', firma: 'X AS', kontakt: 'Ole' });
  assert.equal((await ringOpp({ ...env, ELEVENLABS_UTRINGING_NUMMER_ID: '' }, rad, { fetch: hent })).feil, 'mangler_oppsett');
  assert.equal((await ringOpp(env, { ...rad, til: '12' }, { fetch: hent })).feil, 'ugyldig_nummer');
  const avvist = await ringOpp(env, rad, { fetch: fakeFetch(() => ({ status: 200, body: { success: false, message: 'Number not allowed' } })) });
  assert.equal(avvist.feil, 'avvist');
  const nede = await ringOpp(env, rad, { fetch: fakeFetch(() => ({ status: 500, body: {} })) });
  assert.equal(nede.feil, 'elevenlabs');
  assert.doesNotMatch(nede.melding, /el-testnokkel/);
});

test('lukkGamleSamtaler: spør ElevenLabs om gamle «ringer»-rader og lukker dem', async () => {
  const env = await lagMiljo();
  const db = env.DB;
  await setningNyUtringing(db, { id: 'u1', til: '+4755001234', firma: 'X', naMs: NA }).run();
  await setningNyUtringing(db, { id: 'u2', til: '+4755001235', firma: 'Y', naMs: NA }).run();
  await setningNyUtringing(db, { id: 'u3', til: '+4755001236', firma: 'Z', naMs: NA }).run();
  const gammel = new Date(NA - (SJEKK_ETTER_SEK + 10) * 1000).toISOString();
  await setningOppdaterUtringing(db, 'u1', { status: 'ringer', samtale_id: 'conv_1', ringt: gammel }, NA).run();
  await setningOppdaterUtringing(db, 'u2', { status: 'ringer', samtale_id: 'conv_2', ringt: new Date(NA - 10_000).toISOString() }, NA).run();
  await setningOppdaterUtringing(db, 'u3', { status: 'ringer', samtale_id: '', ringt: gammel }, NA).run();
  const hent = fakeFetch((url) => ({ status: 200, body: url.endsWith('conv_1') ? { status: 'done', metadata: { call_duration_secs: 95.4 } } : { status: 'in-progress' } }));
  assert.equal(await lukkGamleSamtaler(env, db, { naMs: NA, fetch: hent }), 2);
  const u1 = await hentUtringing(db, 'u1');
  assert.equal(u1.status, 'ferdig');
  assert.equal(u1.varighet_sek, 95);
  assert.equal(u1.resultat, 'ukjent');
  assert.equal((await hentUtringing(db, 'u2')).status, 'ringer', 'for fersk');
  assert.equal((await hentUtringing(db, 'u3')).status, 'feil', 'uten samtale-id');
  assert.equal(hent.kall.length, 1);
  const ut = utringingUt(u1);
  assert.equal(ut.til.visning, '55 00 12 34');
  assert.equal(ut.varighetSek, 95);
});
