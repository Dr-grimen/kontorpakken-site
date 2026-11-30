// Små kall mot ElevenLabs (Agents). Nøkkelen står bare i hodet xi-api-key og kommer aldri i et svar eller en feil.
export const API = 'https://api.elevenlabs.io';
export const GYLDIG_ID = /^[A-Za-z0-9_-]{1,128}$/;
export const TIDSAVBRUDD_MS = 15_000;
export const STANDARD_LLM = 'gemini-2.5-flash';
// Flash v2.5 har norsk. Multilingual v2 har IKKE norsk.
export const STANDARD_TALEMODELL = 'eleven_flash_v2_5';
export const LYDFORMAT = 'pcm_16000';
export const ASR = 'scribe_v2_turbo';

export class ElFeil extends Error {
  constructor(melding, { status = 0, kode = '' } = {}) {
    super(melding);
    this.name = 'ElFeil';
    this.status = status;
    this.kode = kode;
  }
}

export function harNokkel(env) {
  return typeof env?.ELEVENLABS_API_KEY === 'string' && env.ELEVENLABS_API_KEY.trim().length > 0;
}

export function talemodell(env) {
  const m = typeof env?.ELEVENLABS_TALEMODELL === 'string' ? env.ELEVENLABS_TALEMODELL.trim() : '';
  return /^[a-z0-9_]{3,60}$/.test(m) && !/multilingual_v2/.test(m) ? m : STANDARD_TALEMODELL;
}

// -> JSON-svaret (eller null). Kaster ElFeil ved manglende nøkkel, nettfeil eller feilstatus.
export async function elKall(env, sti, { metode = 'GET', kropp } = {}, { fetch: hent = globalThis.fetch } = {}) {
  if (!harNokkel(env)) throw new ElFeil('ElevenLabs er ikke satt opp.', { kode: 'mangler_nokkel' });
  const init = { method: metode, headers: { 'xi-api-key': env.ELEVENLABS_API_KEY.trim(), Accept: 'application/json' }, signal: AbortSignal.timeout(TIDSAVBRUDD_MS) };
  if (kropp !== undefined) {
    init.headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(kropp);
  }
  let svar;
  try {
    svar = await hent(`${API}${sti}`, init);
  } catch {
    throw new ElFeil('Fikk ikke kontakt med ElevenLabs.', { kode: 'nettfeil' });
  }
  let data = null;
  try {
    data = await svar.json();
  } catch {
    data = null;
  }
  if (!svar.ok) throw new ElFeil(`ElevenLabs svarte ${svar.status}.`, { status: svar.status, kode: `elevenlabs_${svar.status}` });
  return data;
}

// Status for en samtale. -> { status: 'initiated' | 'in-progress' | 'processing' | 'done' | 'failed' | 'ukjent', varighetSek }
export async function hentSamtaleStatus(env, samtaleId, valg = {}) {
  if (!GYLDIG_ID.test(String(samtaleId ?? ''))) throw new ElFeil('Ugyldig samtale-id.', { kode: 'ugyldig_id' });
  const data = await elKall(env, `/v1/convai/conversations/${encodeURIComponent(samtaleId)}`, {}, valg);
  const status = ['initiated', 'in-progress', 'processing', 'done', 'failed'].includes(data?.status) ? data.status : 'ukjent';
  const sek = Number(data?.metadata?.call_duration_secs ?? 0);
  return { status, varighetSek: Number.isFinite(sek) && sek > 0 ? Math.round(sek) : 0 };
}
