// Sletter den gamle salgsagenten og verktøyet som ble laget under qat20 sitt navn 30.11.2026 (qat20 skal bare ha innkommende).
import { krev, json } from './_env.mjs';
import { API } from '../kjerne/elevenlabs.js';
const { ELEVENLABS_API_KEY } = krev(['ELEVENLABS_API_KEY']);
const h = { 'xi-api-key': ELEVENLABS_API_KEY, Accept: 'application/json' };
for (const [sti, navn] of [['/v1/convai/agents/agent_9701m8pqqg1af6zam31vykng3fze', 'agent «qat20 – utringing Erik»'], ['/v1/convai/tools/tool_2601m8pqqfkafcf9x58y9agmmhy8', 'verktøy qat20_utringing_resultat']]) {
  const r = await json(`${API}${sti}`, { method: 'DELETE', headers: h });
  console.log(`${navn}: ${r.status === 200 || r.status === 204 ? 'slettet' : r.status === 404 ? 'fantes ikke' : `svar ${r.status} ${JSON.stringify(r.data).slice(0, 120)}`}`);
}
