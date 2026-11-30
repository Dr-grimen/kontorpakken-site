import test from 'node:test';
import assert from 'node:assert/strict';
import { lagPassordHash, sjekkPassord, likTekst, lagOktVerdi, lesOkt, kakeHode, sjekkForsok, registrerForsok, nullstillForsok, MAKS_FORSOK, OKT_SEK } from '../kjerne/okt.js';
import { lagMiljo, lagRequest, NA } from './_hjelp.mjs';

test('passord: hash og sjekk', async () => {
  const hash = await lagPassordHash('hemmelig123', { iterasjoner: 1000 });
  assert.match(hash, /^pbkdf2\$1000\$[0-9a-f]{32}\$[0-9a-f]{64}$/);
  assert.equal(await sjekkPassord('hemmelig123', hash), true);
  assert.equal(await sjekkPassord('hemmelig124', hash), false);
  assert.equal(await sjekkPassord('', hash), false);
  assert.equal(await sjekkPassord('hemmelig123', 'tull'), false);
  assert.equal(likTekst('abc', 'abc'), true);
  assert.equal(likTekst('abc', 'abd'), false);
  assert.equal(likTekst('abc', 'abcd'), false);
});

test('økt: kaken gjelder i 12 timer og bare med riktig hemmelighet', async () => {
  const env = await lagMiljo();
  const verdi = await lagOktVerdi(env, NA);
  const kake = kakeHode(lagRequest('/x', { opphav: 'https://motor.eksempel' }), verdi);
  assert.match(kake, /^kp_okt=\d+\.[0-9a-f]{64}; Path=\/; HttpOnly; SameSite=Strict; Max-Age=43200; Secure$/);
  assert.doesNotMatch(kakeHode(lagRequest('/x'), verdi), /Secure/);
  const med = (k, na = NA) => lesOkt(env, lagRequest('/x', { kake: k }), na);
  assert.equal(await med(`kp_okt=${verdi}`), true);
  assert.equal(await med(`kp_okt=${verdi}`, NA + OKT_SEK * 1000 + 1000), false, 'utløpt');
  assert.equal(await med(`kp_okt=${verdi.slice(0, -1)}${verdi.endsWith('0') ? '1' : '0'}`), false, 'tuklet');
  assert.equal(await med(''), false);
  assert.equal(await lesOkt({ ...env, OKT_HEMMELIGHET: 'en-annen-hemmelighet-lang-nok-99' }, lagRequest('/x', { kake: `kp_okt=${verdi}` }), NA), false);
});

test('forsøk: ti på et kvarter, så må en vente', async () => {
  const env = await lagMiljo();
  const ip = '198.51.100.9';
  for (let i = 0; i < MAKS_FORSOK; i++) {
    assert.equal((await sjekkForsok(env.DB, ip, NA + i * 1000)).ok, true);
    await registrerForsok(env.DB, ip, NA + i * 1000);
  }
  const s = await sjekkForsok(env.DB, ip, NA + 20_000);
  assert.equal(s.ok, false);
  assert.ok(s.ventSek > 0 && s.ventSek <= 15 * 60);
  assert.equal((await sjekkForsok(env.DB, ip, NA + 16 * 60 * 1000)).ok, true, 'vinduet er over');
  await nullstillForsok(env.DB, ip);
  assert.equal((await sjekkForsok(env.DB, ip, NA + 20_000)).ok, true);
});
