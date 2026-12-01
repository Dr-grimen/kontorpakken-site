import test from 'node:test';
import assert from 'node:assert/strict';
import {
  feilFra, innloggingsFeil, kundeStatusTekst, kundeStatusKlasse, oppsettLinjer, kundeKropp, utboksStatusTekst, utboksKanSendes,
  utringingBryterTekst, utringingForklaring, utringingRad, utringingKnappTekst, utringingKanRinge, utringingKropp, utringingFeil, utringingEpostKnapp,
} from '../nettside/js/oversyn-logikk.js';
import { NYNORSK } from './_hjelp.mjs';

test('feil og innlogging som tekst', () => {
  assert.equal(feilFra(401, null).kode, 'ikke_innlogget');
  assert.equal(feilFra(0, null).kode, 'ingen_kontakt');
  assert.equal(feilFra(400, { ok: false, feil: { kode: 'ugyldig', melding: 'x', felt: { a: 'A.' } } }).felt.a, 'A.');
  assert.equal(innloggingsFeil(200, { ok: true }).slag, 'inn');
  assert.equal(innloggingsFeil(401, null).slag, 'passord');
  assert.match(innloggingsFeil(429, { ok: false, feil: { ventSek: 90 } }).tekst, /90 sekunder/);
  assert.match(innloggingsFeil(503, null).tekst, /passord.mjs/);
});

test('kunder: status, oppsett og kroppen', () => {
  assert.equal(kundeStatusTekst('aktiv'), 'Klar (aktiv)');
  assert.equal(kundeStatusTekst('tull'), 'Betalt, venter på oppsett');
  assert.equal(kundeStatusKlasse('aktiv'), 'merkelapp--ok');
  assert.equal(kundeStatusKlasse('stoppet'), 'merkelapp--feil');
  assert.deepEqual(oppsettLinjer({ jobb: 'Ringe', om: 'Snekker', apningstider: '', telefon: '+4755001234', annet: ' ' }), [['Jobben KI-en skal gjøre', 'Ringe'], ['Om bedriften', 'Snekker'], ['Telefon', '+4755001234']]);
  assert.deepEqual(oppsettLinjer(null), []);
  assert.deepEqual(kundeKropp({ status: 'aktiv', instruks: ' Slik … ', kiNummer: ' 55 00 12 34 ', notat: 'x' }), { status: 'aktiv', notat: 'x', instruks: 'Slik …', kiNummer: '55 00 12 34' });
  assert.deepEqual(kundeKropp({ status: 'aktiv', instruks: '', kiNummer: '55 00 12 34', notat: '' }), { status: 'aktiv', notat: '' }, 'uten instruks sendes ikke nummeret');
  assert.deepEqual(kundeKropp({ status: 'stoppet', instruks: 'x', kiNummer: '55 00 12 34', notat: '' }), { status: 'stoppet', notat: '' });
  for (const t of Object.values({ a: kundeStatusTekst('ny'), b: kundeStatusTekst('oppsett_mottatt'), c: kundeStatusTekst('betaling_feilet') })) assert.doesNotMatch(t, NYNORSK);
});

test('utboks: statustekst og om den kan sendes', () => {
  assert.match(utboksStatusTekst({ status: 'sendt', sendt: '2026-12-01T10:00:00Z' }), /^Sendt /);
  assert.equal(utboksStatusTekst({ status: 'feil', feil: 'brevo_401' }), 'Feil (brevo_401)');
  assert.equal(utboksStatusTekst({ status: 'venter' }), 'Venter (sending slått av)');
  assert.equal(utboksKanSendes({ status: 'feil' }, true), true);
  assert.equal(utboksKanSendes({ status: 'sendt' }, true), false);
  assert.equal(utboksKanSendes({ status: 'feil' }, false), false);
});

test('utringing: bryter, rad, knapp, feil', () => {
  assert.equal(utringingBryterTekst(false), 'Av');
  assert.match(utringingForklaring(false), /slått av/);
  assert.match(utringingForklaring(true, ['X']), /mangler: X/);
  assert.match(utringingForklaring(true, []), /Trykk «Ring»/);
  const rad = utringingRad({ firma: ' X  AS ', kontakt: 'Ole', til: { visning: '55 00 12 34' }, status: 'ferdig', resultat: 'interessert', onsker: 'lenke', epost: 'a@b.no', notat: 'n', ringt: '2026-12-01T10:00:00Z' });
  assert.deepEqual(rad, { firma: 'X AS', kontakt: 'Ole', telefon: '55 00 12 34', status: 'Ferdig', utfall: 'Interessert · vil ha e-post med lenke · a@b.no · n', ringt: '2026-12-01T10:00:00Z' });
  assert.equal(utringingRad({}).status, 'Ikke ringt');
  assert.equal(utringingKnappTekst({ status: 'ringer' }), 'Ringer …');
  assert.equal(utringingKnappTekst({ status: 'ferdig' }), 'Ring igjen');
  assert.equal(utringingKanRinge(true, [], { status: 'planlagt' }), true);
  assert.equal(utringingKanRinge(false, [], { status: 'planlagt' }), false);
  assert.equal(utringingKanRinge(true, ['X'], { status: 'planlagt' }), false);
  assert.deepEqual(utringingKropp({ telefon: ' 1 ', firma: 'A  B' }), { telefon: '1', firma: 'A B', kontakt: '' });
  assert.equal(utringingFeil(400, { ok: false, feil: { kode: 'ugyldig', melding: 'x', felt: { a: 'A.', b: 'B.' } } }), 'A. B.');
  assert.match(utringingFeil(503, { ok: false, feil: { kode: 'mangler_oppsett', melding: 'Ikke satt opp.', mangler: ['A'] } }), /Mangler: A\./);
  assert.equal(utringingEpostKnapp({ epostSendt: 'x' }), 'Send e-post igjen');
  for (const t of [utringingForklaring(false), utringingForklaring(true), utringingFeil(401, null)]) assert.doesNotMatch(t, NYNORSK);
});

test('Ringeren for kundene og E-postsvareren i oversynet', async () => {
  const { ringingRad, ringingKropp, ringingKundevalg, epostsvarStatusTekst } = await import('../nettside/js/oversyn-logikk.js');
  const rad = ringingRad({ firma: 'X AS', navn: 'Ola', til: { visning: '91 23 45 67' }, grunn: 'minne om time', status: 'ferdig', resultat: 'bekreftet', notat: 'kommer', epostSendt: '2026-12-01T10:00:00Z', ringt: '2026-12-01T09:00:00Z' });
  assert.deepEqual(rad, { firma: 'X AS', til: 'Ola · 91 23 45 67', grunn: 'minne om time', status: 'Ferdig', utfall: 'Bekreftet · kommer · e-post sendt', ringt: '2026-12-01T09:00:00Z' });
  assert.deepEqual(ringingKropp({ kundeId: ' k1 ', telefon: '1', navn: '', grunn: ' x ' }), { kundeId: 'k1', telefon: '1', navn: '', grunn: 'x' });
  assert.deepEqual(ringingKundevalg([{ id: 'a', firma: 'A', pakke: 'begge', status: 'aktiv' }, { id: 'b', firma: 'B', pakke: 'epost', status: 'aktiv' }, { id: 'c', firma: '', epost: 'c@x.no', pakke: 'ringer', status: 'ny' }]), [{ id: 'a', tekst: 'A' }, { id: 'c', tekst: 'c@x.no (ikke klar ennå)' }]);
  assert.equal(epostsvarStatusTekst({ status: 'utkast_sendt' }), 'Utkast sendt');
  assert.equal(epostsvarStatusTekst({ status: 'feil', feil: 'ki: nede' }), 'Feil (ki: nede)');
});
