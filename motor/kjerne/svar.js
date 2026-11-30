// Felles svar- og forespørselshjelp for alle /api-kall.
// Svarformat: { ok: true, ... } eller { ok: false, feil: { kode, melding, felt? } }. Meldinger er på bokmål
// og kan vises rett til kunden.

const FASTE_HODER = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
};

export function json(data, status = 200, hoder = {}) {
  return new Response(JSON.stringify(data), { status, headers: { ...FASTE_HODER, ...hoder } });
}

export function ok(data = {}, status = 200, hoder = {}) {
  return json({ ok: true, ...data }, status, hoder);
}

export function feil(status, kode, melding, ekstra = {}, hoder = {}) {
  return json({ ok: false, feil: { kode, melding, ...ekstra } }, status, hoder);
}

// Leser en JSON-kropp med tak på størrelse. Gir { ok: true, data } eller { ok: false, svar } der svar er et
// ferdig feilsvar. Kroppen må være et JSON-objekt sendt som application/json (vern mot skjema-innsending
// fra andre nettsteder).
export async function lesJson(request, maksByte = 64_000) {
  const type = (request.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase();
  if (type !== 'application/json') {
    return { ok: false, svar: feil(415, 'feil_format', 'Forespørselen må sendes som JSON.') };
  }
  const oppgitt = Number(request.headers.get('Content-Length') || 0);
  if (oppgitt > maksByte) {
    return { ok: false, svar: feil(413, 'for_stor', 'Det ble sendt for mye tekst.') };
  }
  let tekst = '';
  try {
    const leser = request.body?.getReader();
    if (leser) {
      const dekoder = new TextDecoder();
      let lest = 0;
      for (;;) {
        const { done, value } = await leser.read();
        if (done) break;
        lest += value.byteLength;
        if (lest > maksByte) {
          await leser.cancel();
          return { ok: false, svar: feil(413, 'for_stor', 'Det ble sendt for mye tekst.') };
        }
        tekst += dekoder.decode(value, { stream: true });
      }
      tekst += dekoder.decode();
    }
  } catch {
    return { ok: false, svar: feil(400, 'ugyldig_json', 'Vi klarte ikke å lese forespørselen.') };
  }
  let data;
  try {
    data = JSON.parse(tekst);
  } catch {
    return { ok: false, svar: feil(400, 'ugyldig_json', 'Vi klarte ikke å lese forespørselen.') };
  }
  if (data === null || typeof data !== 'object' || Array.isArray(data)) {
    return { ok: false, svar: feil(400, 'ugyldig_json', 'Vi klarte ikke å lese forespørselen.') };
  }
  return { ok: true, data };
}

// Sant når en forespørsel som endrer noe kommer fra vår egen side. Nettlesere sender alltid Origin på
// POST/PATCH/DELETE fra et annet nettsted, så en fremmed Origin blir avvist. Mangler Origin (curl, tester),
// slipper den gjennom – slike kall har uansett ingen informasjonskapsel fra nettleseren til et offer.
export function sammeOpphav(request) {
  const opphav = request.headers.get('Origin');
  if (!opphav) return true;
  try {
    return new URL(opphav).host === new URL(request.url).host;
  } catch {
    return false;
  }
}

export function klientIp(request) {
  return request.headers.get('CF-Connecting-IP') || 'ukjent';
}
