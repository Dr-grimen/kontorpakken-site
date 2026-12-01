// POST /api/oversyn/ringing/{id}/ring – Ringeren ringer personen på vegne av kunden. Bak UTRINGING_PA.
import { ok, feil, sammeOpphav } from '../../../../../kjerne/svar.js';
import { krevAdmin } from '../../../../../kjerne/okt.js';
import { iso } from '../../../../../kjerne/lager.js';
import { hentKunde } from '../../../../../kjerne/kunde.js';
import { utringingErPa } from '../../../../../kjerne/utringing.js';
import { hentRinging, ringOppKunde, setningOppdaterRinging, ringingUt, manglerRinger, sorgForRingerAgent } from '../../../../../kjerne/ringer.js';
import { MELDING_AV } from '../../utringing/[id]/ring.js';

export async function ringForKunde({ request, env, params }, { na = Date.now(), fetch } = {}) {
  if (!sammeOpphav(request)) return feil(403, 'feil_opphav', 'Må gjøres fra oversynet.');
  const stopp = await krevAdmin(env, request, na);
  if (stopp) return stopp;
  if (!utringingErPa(env)) return feil(403, 'utringing_av', MELDING_AV);
  const mangler = manglerRinger(env);
  if (mangler.length) return feil(503, 'mangler_oppsett', 'Ringeren er ikke satt opp ennå.', { mangler });
  const rad = await hentRinging(env.DB, params?.id);
  if (!rad) return feil(404, 'finnes_ikke', 'Vi fant ikke samtalen i lista.');
  if (rad.status === 'ringer') return feil(409, 'pagar', 'Ringeren ringer dit allerede.');
  const kunde = await hentKunde(env.DB, rad.kunde_id);
  if (!kunde) return feil(404, 'ukjent_kunde', 'Kunden finnes ikke lenger.');
  if (kunde.status !== 'aktiv') return feil(409, 'ikke_klar', 'Kunden er ikke satt til «Klar (aktiv)» ennå.');
  const valg = fetch ? { fetch } : {};
  let k = kunde;
  if (!k.agent_id) {
    try {
      await sorgForRingerAgent(env, env.DB, k, { ...valg, naMs: na });
      k = await hentKunde(env.DB, kunde.id);
    } catch (e) {
      return feil(502, 'elevenlabs', `Fikk ikke laget Ringeren hos ElevenLabs: ${String(e?.message || e).slice(0, 120)}`);
    }
  }
  const svar = await ringOppKunde(env, rad, k, valg);
  if (!svar.ok) {
    await setningOppdaterRinging(env.DB, rad.id, { status: 'feil', notat: svar.melding || svar.feil }, na).run();
    return feil(502, svar.feil === 'avvist' ? 'avvist' : 'elevenlabs', svar.melding || 'ElevenLabs tok ikke imot samtalen.', { rad: ringingUt({ ...(await hentRinging(env.DB, rad.id)), firma: k.firma }) });
  }
  await setningOppdaterRinging(env.DB, rad.id, { status: 'ringer', samtale_id: svar.samtaleId, ringt: iso(na), resultat: '', notat: '' }, na).run();
  return ok({ rad: ringingUt({ ...(await hentRinging(env.DB, rad.id)), firma: k.firma }) });
}

export function onRequestPost(context) {
  return ringForKunde(context);
}

export function onRequest() {
  return feil(405, 'feil_metode', 'Bruk POST.');
}
