import test from 'node:test';
import assert from 'node:assert/strict';
import { sendEpost, sendIgjen, utboksListe, erEpostadresse, BREVO_API } from '../kjerne/epost.js';
import { velkomstEpost, kvitteringEpost, klarEpost, pitchEpost, betalingFeiletEpost, avsluttetEpost, oppsettMottattEpost, varselEpost, escHtml } from '../kjerne/epostmalar.js';
import { lagMiljo, fakeFetch, rader, NA, NYNORSK } from './_hjelp.mjs';

test('sendEpost: Brevo får meldingen, raden blir «sendt», nøkkelen står bare i hodet', async () => {
  const env = await lagMiljo();
  const hent = fakeFetch(() => ({ status: 201, body: { messageId: '<x@brevo>' } }));
  const r = await sendEpost(env, { til: 'post@firma.eksempel', emne: 'Hei', tekst: 'Tekst', html: '<p>Tekst</p>', naMs: NA }, { fetch: hent });
  assert.equal(r.sendt, true);
  assert.equal(hent.kall.length, 1);
  assert.equal(hent.kall[0].url, BREVO_API);
  assert.equal(hent.kall[0].init.headers['api-key'], 'brevo-testnokkel');
  const kropp = JSON.parse(hent.kall[0].init.body);
  assert.deepEqual(kropp.sender, { name: 'Kontorpakken', email: 'hei@dataindokalo.site' });
  assert.equal(kropp.to[0].email, 'post@firma.eksempel');
  assert.equal(kropp.htmlContent, '<p>Tekst</p>');
  assert.doesNotMatch(kropp.textContent + kropp.subject, /brevo-testnokkel/);
  const [rad] = await rader(env, 'SELECT * FROM utboks');
  assert.equal(rad.status, 'sendt');
  assert.ok(rad.sendt);
});

test('sendEpost: feil hos Brevo gir «feil» med kode, og kan sendes igjen', async () => {
  const env = await lagMiljo();
  let svar = { status: 401, body: { code: 'unauthorized', message: 'Key not found' } };
  const hent = fakeFetch(() => svar);
  const r = await sendEpost(env, { til: 'post@firma.eksempel', emne: 'Hei', tekst: 'Tekst', naMs: NA }, { fetch: hent });
  assert.equal(r.sendt, false);
  assert.equal(r.feil, 'brevo_401_unauthorized');
  let [rad] = await rader(env, 'SELECT * FROM utboks');
  assert.equal(rad.status, 'feil');
  svar = { status: 201, body: {} };
  const r2 = await sendIgjen(env, rad.id, { naMs: NA + 1000, fetch: hent });
  assert.equal(r2.sendt, true);
  [rad] = await rader(env, 'SELECT * FROM utboks');
  assert.equal(rad.status, 'sendt');
  assert.equal(rad.feil, '');
  assert.equal((await sendIgjen(env, rad.id, { fetch: hent })).feil, 'alt_sendt');
  assert.equal((await sendIgjen(env, 'finnes-ikke', { fetch: hent })).feil, 'finnes_ikke');
});

test('sendEpost: slått av -> ligger som «venter», ingen nettkall; nettfeil og manglende avsender', async () => {
  const env = await lagMiljo({ EPOST_SEND_DISABLED: 'ja' });
  const hent = fakeFetch();
  const r = await sendEpost(env, { til: 'post@firma.eksempel', emne: 'Hei', tekst: 'Tekst', naMs: NA }, { fetch: hent });
  assert.equal(r.status, 'venter');
  assert.equal(hent.kall.length, 0);
  const liste = await utboksListe(env.DB);
  assert.equal(liste.length, 1);
  assert.equal(liste[0].status, 'venter');
  assert.equal('html' in liste[0], false);

  const env2 = await lagMiljo({ EPOST_FRA: '' });
  const r2 = await sendEpost(env2, { til: 'post@firma.eksempel', emne: 'Hei', tekst: 'Tekst', naMs: NA }, { fetch: hent });
  assert.equal(r2.feil, 'mangler_avsender');
  const env3 = await lagMiljo();
  const r3 = await sendEpost(env3, { til: 'post@firma.eksempel', emne: 'Hei', tekst: 'Tekst', naMs: NA }, { fetch: async () => { throw new Error('nede'); } });
  assert.equal(r3.feil, 'ingen_kontakt');
  await assert.rejects(() => sendEpost(env3, { til: 'a@b.no', emne: '', tekst: 'x' }), /mangler emne/);
  assert.equal(erEpostadresse('a@b.no'), true);
  assert.equal(erEpostadresse('a@b'), false);
});

test('malene: bokmål, riktig innhold, trygge lenker, escapet HTML', () => {
  const v = velkomstEpost({ firma: 'Bergen Snekkerservice AS', kontakt: 'Kari', pakkeNavn: 'Kontoragenten', prisKr: 2490, oppsettLenke: 'https://dataindokalo.site/oppsett.html?kode=abc' });
  assert.equal(v.emne, 'Velkommen til Kontorpakken – neste steg for Bergen Snekkerservice AS');
  assert.match(v.tekst, /Hei, Kari!/);
  assert.match(v.tekst, /2 490 kr i måneden/);
  assert.match(v.tekst, /https:\/\/dataindokalo\.site\/oppsett\.html\?kode=abc/);
  assert.match(v.html, /Fortell oss om jobben<\/a>/);
  const uten = velkomstEpost({ firma: 'X', oppsettLenke: 'http://usikker.eksempel' });
  assert.doesNotMatch(uten.tekst, /usikker/);

  const k = kvitteringEpost({ firma: 'X AS', kontakt: 'Ola', pakkeNavn: 'Ringeren', belopKr: 1490, periodeFra: '2026-12-01T00:00:00Z', periodeTil: '2027-01-01T00:00:00Z', fakturaLenke: 'https://invoice.stripe.com/i/x', fakturaNummer: 'KP-1' });
  assert.equal(k.emne, 'Kvittering fra Kontorpakken: 1 490 kr (KP-1)');
  assert.match(k.tekst, /1\. desember 2026 til 1\. januar 2027/);
  assert.match(k.tekst, /uten merverdiavgift/);
  assert.match(k.tekst, /https:\/\/invoice\.stripe\.com\/i\/x/);

  const kl = klarEpost({ firma: 'X AS', kontakt: 'Ola', pakkeNavn: 'Ringeren', instruks: 'Send lista til oss hver morgen.\nVi ringer mellom 9 og 16.', kiNummer: '56 99 40 18' });
  assert.equal(kl.emne, 'Ringeren er klar – X AS');
  assert.match(kl.tekst, /Send lista til oss hver morgen\.\nVi ringer mellom 9 og 16\./);
  assert.match(kl.tekst, /ringer fra 56 99 40 18/);
  assert.match(kl.html, /Send lista til oss hver morgen\.<br>Vi ringer/);
  assert.doesNotMatch(klarEpost({ firma: 'X', instruks: 'x' }).tekst, /ringer fra/);

  const p = pitchEpost({ firma: 'Y', kontakt: 'Per', nettside: 'https://dataindokalo.site' });
  assert.match(p.tekst, /https:\/\/dataindokalo\.site\/#priser/);
  assert.doesNotMatch(p.tekst, /qat20/i);
  const p2 = pitchEpost({ firma: 'Y', nettside: 'javascript:alert(1)' });
  assert.match(p2.tekst, /https:\/\/dataindokalo\.site\/#priser/);

  const x = oppsettMottattEpost({ firma: '<b>Tull</b> & Co' });
  assert.match(x.html, /&lt;b&gt;Tull&lt;\/b&gt; &amp; Co/);
  assert.equal(escHtml(`<a href="x">'`), '&lt;a href=&quot;x&quot;&gt;&#39;');

  const va = varselEpost({ emne: 'Ny kunde: X', linjer: [['Bedrift', 'X'], ['E-post', '']] });
  assert.match(va.tekst, /E-post: –/);
  for (const e of [v, k, kl, p, x, va, betalingFeiletEpost({ firma: 'X', nesteForsok: '2026-12-05T00:00:00Z' }), avsluttetEpost({ firma: 'X' })]) {
    assert.doesNotMatch(e.tekst, NYNORSK, e.emne);
    assert.doesNotMatch(e.tekst, /qat20/i, e.emne);
    assert.match(e.tekst, /Indokalo AS, org\.nr\. 937 822 553/);
  }
  assert.match(betalingFeiletEpost({ firma: 'X', nesteForsok: '2026-12-05T00:00:00Z' }).tekst, /5\. desember 2026/);
});
