// Oversynet: logger inn, henter alt fra /api/oversyn og tegner det. Bare Sondre.
import {
  feilFra, innloggingsFeil, formaterTidspunkt, kundeStatusTekst, kundeStatusKlasse, KUNDE_STATUS, oppsettLinjer, kundeKropp,
  utboksStatusTekst, utboksKanSendes, utringingBryterTekst, utringingForklaring, utringingRad, utringingKanRinge, utringingKropp,
  utringingFeil, utringingKnappTekst, utringingEpostKnapp, ringingRad, ringingKropp, ringingKundevalg, epostsvarStatusTekst,
} from './oversyn-logikk.js?v=20261201-1';

const $ = (id) => document.getElementById(id);
let data = null;

async function api(metode, sti, kropp) {
  const init = { method: metode, credentials: 'same-origin', headers: {} };
  if (kropp !== undefined) {
    init.headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(kropp);
  }
  try {
    const svar = await fetch(sti, init);
    let d = null;
    try {
      d = await svar.json();
    } catch {
      d = null;
    }
    return { status: svar.status, data: d, ventSek: Number(svar.headers.get('Retry-After') || 0) };
  } catch {
    return { status: 0, data: null, ventSek: 0 };
  }
}

function melding(id, tekst, feil = false) {
  const el = $(id);
  el.textContent = tekst || '';
  el.classList.toggle('tilbakemelding--feil', Boolean(tekst) && feil);
}

function visSkjerm(navn) {
  $('laster').hidden = true;
  $('skjerm-inn').hidden = navn !== 'inn';
  $('skjerm-oversyn').hidden = navn !== 'oversyn';
  if (navn === 'inn') $('passord').focus();
}

function el(tag, attrs = {}, ...barn) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v;
    else if (k === 'text') e.textContent = v;
    else if (k.startsWith('data-')) e.dataset[k.slice(5)] = v;
    else if (v !== undefined && v !== null && v !== false) e.setAttribute(k, v === true ? '' : v);
  }
  for (const b of barn) if (b !== null && b !== undefined) e.append(b);
  return e;
}

// ---------- kunder ----------

function kundeKort(k) {
  const status = el('span', { class: `merkelapp ${kundeStatusKlasse(k.status)}`, text: kundeStatusTekst(k.status) });
  const tittel = el('h3', { style: 'margin:0 0 4px;font-size:1.05rem' }, `${k.firma || 'Uten navn'} `, status);
  const linje = el('p', { class: 'dempa', style: 'margin:0 0 6px' }, [k.kontakt, k.epost, k.telefon, k.orgnr ? `org.nr. ${k.orgnr}` : '', `${k.pakkeNavn} (${k.prisKr} kr/mnd)`, k.periodeTil ? `betalt til ${formaterTidspunkt(k.periodeTil)}` : '', `bestilt ${formaterTidspunkt(k.opprettet)}`, k.agentId ? 'Ringer-agent laget' : '', k.epostAdresse ? `E-postsvareren: ${k.epostAdresse}` : ''].filter(Boolean).join(' · '));
  const linjer = oppsettLinjer(k.oppsett);
  const oppsett = el('div', { class: 'oppsett' });
  if (linjer.length) {
    const dl = el('dl');
    for (const [n, v] of linjer) dl.append(el('dt', { text: n }), el('dd', { text: v }));
    oppsett.append(el('details', {}, el('summary', { text: `Oppsettet fra kunden (${formaterTidspunkt(k.oppsettMottatt)})` }), dl));
  } else {
    oppsett.append(el('p', { class: 'dempa', style: 'margin:0' }, 'Kunden har ikke fylt ut oppsettet ennå. Lenken de fikk: ', el('a', { href: k.oppsettLenke, text: k.oppsettLenke })));
  }
  const velg = el('select', { id: `k-status-${k.id}` });
  for (const [verdi, tekst] of Object.entries(KUNDE_STATUS)) velg.append(el('option', { value: verdi, text: tekst, selected: verdi === k.status }));
  const instruks = el('textarea', { id: `k-instruks-${k.id}`, placeholder: 'Slik bruker dere KI-ansatten … (sendes til kunden når status settes til «Klar»)' });
  const nummer = el('input', { id: `k-nummer-${k.id}`, type: 'tel', placeholder: '55 00 12 34 (bare Ringeren)', autocomplete: 'off' });
  const notat = el('input', { id: `k-notat-${k.id}`, type: 'text', value: k.notat || '', maxlength: '500', autocomplete: 'off' });
  const skjema = el('div', { class: 'kunde-skjema' },
    el('div', { class: 'felt', style: 'grid-column:1/-1' }, el('label', { for: `k-instruks-${k.id}`, text: 'Instruks til kunden (ved «Klar»): hvordan KI-ansatten brukes' }), instruks),
    el('div', { class: 'felt' }, el('label', { for: `k-status-${k.id}`, text: 'Status' }), velg),
    el('div', { class: 'felt' }, el('label', { for: `k-nummer-${k.id}`, text: 'Nummeret Ringeren ringer fra (valgfritt)' }), nummer),
    el('div', { class: 'felt' }, el('label', { for: `k-notat-${k.id}`, text: 'Notat' }), notat),
    el('div', { class: 'handlinger' },
      el('button', { type: 'button', class: 'knapp knapp--liten', 'data-lagre': k.id, text: 'Lagre' }),
      el('button', { type: 'button', class: 'knapp knapp--lys knapp--liten', 'data-velkomst': k.id, text: 'Send velkomst på nytt' }),
    ),
  );
  return el('div', { style: 'padding:12px 0;border-top:1px solid var(--line)' }, tittel, linje, oppsett, skjema);
}

function visKunder() {
  const kunder = data.kunder || [];
  $('k-antall').textContent = String(kunder.length);
  $('k-tom').hidden = kunder.length > 0;
  $('k-liste').replaceChildren(...kunder.map(kundeKort));
}

$('k-liste').addEventListener('click', async (h) => {
  const lagre = h.target.closest('button[data-lagre]');
  const velkomst = h.target.closest('button[data-velkomst]');
  const knapp = lagre || velkomst;
  if (!knapp || knapp.disabled) return;
  const id = lagre ? lagre.dataset.lagre : velkomst.dataset.velkomst;
  const kropp = lagre ? kundeKropp({ status: $(`k-status-${id}`).value, instruks: $(`k-instruks-${id}`).value, kiNummer: $(`k-nummer-${id}`).value, notat: $(`k-notat-${id}`).value }) : { sendIgjen: 'velkomst' };
  knapp.disabled = true;
  melding('k-melding', '');
  const { status, data: d } = await api('POST', `/api/oversyn/kunde/${encodeURIComponent(id)}`, kropp);
  knapp.disabled = false;
  if (status === 200 && d?.ok === true) {
    await hent(false);
    if (d.sendt) melding('k-melding', d.sendt.sendt ? `E-posten er sendt til ${d.kunde.epost}.` : `Lagret. E-posten ligger i utboksen (${d.sendt.feil || d.sendt.status}).`);
    else melding('k-melding', 'Lagret.');
    return;
  }
  const f = feilFra(status, d);
  melding('k-melding', f.felt ? Object.values(f.felt).join(' ') : f.melding, true);
});

// ---------- utboks ----------

function visUtboks() {
  const liste = data.utboks || [];
  $('e-antall').textContent = String(liste.length);
  $('e-tom').hidden = liste.length > 0;
  $('e-tabell').hidden = liste.length === 0;
  $('e-liste').replaceChildren(...liste.map((r) => {
    const td = el('td', { class: 'handlinger' });
    if (utboksKanSendes(r, data.epostPa)) td.append(el('button', { type: 'button', class: 'knapp knapp--liten', 'data-send': r.id, text: 'Send på nytt' }));
    return el('tr', {}, el('td', { text: formaterTidspunkt(r.opprettet) }), el('td', { text: r.til }), el('td', { text: r.emne }), el('td', { text: utboksStatusTekst(r) }), td);
  }));
}

$('e-liste').addEventListener('click', async (h) => {
  const knapp = h.target.closest('button[data-send]');
  if (!knapp || knapp.disabled) return;
  knapp.disabled = true;
  melding('e-melding', '');
  const { status, data: d } = await api('POST', `/api/oversyn/epost/${encodeURIComponent(knapp.dataset.send)}/send`, {});
  knapp.disabled = false;
  if (status === 200 && d?.ok === true) {
    await hent(false);
    melding('e-melding', d.sendt ? 'Sendt.' : `Gikk ikke: ${d.feil || d.status}.`, !d.sendt);
    return;
  }
  melding('e-melding', feilFra(status, d).melding, true);
});

// ---------- utringing ----------

function visUtringing() {
  const u = data.utringing || { pa: false, mangler: [], liste: [] };
  $('ut-bryter').textContent = utringingBryterTekst(u.pa);
  $('ut-bryter').classList.toggle('merkelapp--varm', u.pa);
  $('ut-bryter').classList.toggle('merkelapp--gra', !u.pa);
  $('ut-forklaring').textContent = utringingForklaring(u.pa, u.mangler);
  $('ut-liste').replaceChildren(...u.liste.map((r) => {
    const rad = utringingRad(r);
    const td = el('td', { class: 'handlinger' });
    const ring = el('button', { type: 'button', class: 'knapp knapp--liten', 'data-ring': r.id, text: utringingKnappTexts(r) });
    ring.disabled = !utringingKanRinge(u.pa, u.mangler, r);
    td.append(ring);
    if (r.epost) td.append(el('button', { type: 'button', class: 'knapp knapp--lys knapp--liten', 'data-epost': r.id, text: utringingEpostKnapp(r) }));
    return el('tr', {},
      el('td', { text: rad.kontakt ? `${rad.firma} (${rad.kontakt})` : rad.firma }),
      el('td', { text: rad.telefon }),
      el('td', { text: rad.ringt ? `${rad.status} ${formaterTidspunkt(rad.ringt)}` : rad.status }),
      el('td', { text: rad.utfall }),
      td,
    );
  }));
  $('ut-tabell').hidden = u.liste.length === 0;
  $('ut-tom').hidden = u.liste.length > 0;
}
const utringingKnappTexts = utringingKnappTekst;

$('ut-skjema').addEventListener('submit', async (h) => {
  h.preventDefault();
  const kropp = utringingKropp({ telefon: $('ut-telefon').value, firma: $('ut-firma').value, kontakt: $('ut-kontakt').value });
  $('ut-legg-til').disabled = true;
  melding('ut-melding', '');
  const { status, data: d } = await api('POST', '/api/oversyn/utringing', kropp);
  $('ut-legg-til').disabled = false;
  if (status === 201 && d?.ok === true) {
    $('ut-skjema').reset();
    $('ut-telefon').focus();
    await hent(false);
    melding('ut-melding', `${d.rad?.firma || 'Bedriften'} er lagt i lista.`);
    return;
  }
  melding('ut-melding', utringingFeil(status, d), true);
});

$('ut-liste').addEventListener('click', async (h) => {
  const epost = h.target.closest('button[data-epost]');
  const ring = h.target.closest('button[data-ring]');
  const knapp = epost || ring;
  if (!knapp || knapp.disabled) return;
  const id = epost ? epost.dataset.epost : ring.dataset.ring;
  const r = (data.utringing?.liste || []).find((x) => String(x.id) === id);
  if (!r) return;
  knapp.disabled = true;
  const tekst = knapp.textContent;
  knapp.textContent = 'Vent …';
  melding('ut-melding', '');
  const { status, data: d } = await api('POST', `/api/oversyn/utringing/${encodeURIComponent(id)}/${epost ? 'epost' : 'ring'}`, {});
  if (status === 200 && d?.ok === true) {
    await hent(false);
    if (epost) melding('ut-melding', d.sendt ? `E-posten med lenke er sendt til ${r.epost}.` : `E-posten ligger i utboksen (${d.feil || d.status}).`, !d.sendt);
    else melding('ut-melding', `Erik ringer til ${r.firma || 'bedriften'} nå. Utfallet kommer i lista når samtalen er over.`);
    return;
  }
  knapp.disabled = false;
  knapp.textContent = tekst;
  melding('ut-melding', utringingFeil(status, d), true);
});

// ---------- Ringeren for kundene ----------

function visRinging() {
  const u = data.ringing || { pa: false, mangler: [], liste: [] };
  $('ri-bryter').textContent = utringingBryterTekst(u.pa);
  $('ri-bryter').classList.toggle('merkelapp--varm', u.pa);
  $('ri-bryter').classList.toggle('merkelapp--gra', !u.pa);
  const valg = $('ri-kunde');
  const valgt = valg.value;
  valg.replaceChildren(el('option', { value: '', text: 'Velg kunde' }), ...ringingKundevalg(data.kunder).map((k) => el('option', { value: k.id, text: k.tekst, selected: k.id === valgt })));
  $('ri-liste').replaceChildren(...u.liste.map((r) => {
    const rad = ringingRad(r);
    const td = el('td', { class: 'handlinger' });
    const ring = el('button', { type: 'button', class: 'knapp knapp--liten', 'data-ringing': r.id, text: utringingKnappTekst(r) });
    ring.disabled = !utringingKanRinge(u.pa, u.mangler, r);
    td.append(ring);
    return el('tr', {}, el('td', { text: rad.firma }), el('td', { text: rad.til }), el('td', { text: rad.grunn }), el('td', { text: rad.ringt ? `${rad.status} ${formaterTidspunkt(rad.ringt)}` : rad.status }), el('td', { text: rad.utfall }), td);
  }));
  $('ri-tabell').hidden = u.liste.length === 0;
  $('ri-tom').hidden = u.liste.length > 0;
}

$('ri-skjema').addEventListener('submit', async (h) => {
  h.preventDefault();
  const kropp = ringingKropp({ kundeId: $('ri-kunde').value, telefon: $('ri-telefon').value, navn: $('ri-navn').value, grunn: $('ri-grunn').value });
  $('ri-legg-til').disabled = true;
  melding('ri-melding', '');
  const { status, data: d } = await api('POST', '/api/oversyn/ringing', kropp);
  $('ri-legg-til').disabled = false;
  if (status === 201 && d?.ok === true) {
    $('ri-telefon').value = '';
    $('ri-navn').value = '';
    $('ri-grunn').value = '';
    await hent(false);
    melding('ri-melding', `Lagt i lista for ${d.rad?.firma || 'kunden'}.`);
    return;
  }
  melding('ri-melding', utringingFeil(status, d), true);
});

$('ri-liste').addEventListener('click', async (h) => {
  const knapp = h.target.closest('button[data-ringing]');
  if (!knapp || knapp.disabled) return;
  const id = knapp.dataset.ringing;
  knapp.disabled = true;
  const tekst = knapp.textContent;
  knapp.textContent = 'Vent …';
  melding('ri-melding', '');
  const { status, data: d } = await api('POST', `/api/oversyn/ringing/${encodeURIComponent(id)}/ring`, {});
  if (status === 200 && d?.ok === true) {
    await hent(false);
    melding('ri-melding', 'Ringeren ringer nå. Utfallet kommer i lista, og kunden får e-post.');
    return;
  }
  knapp.disabled = false;
  knapp.textContent = tekst;
  melding('ri-melding', utringingFeil(status, d), true);
});

function visEpostsvar() {
  const liste = data.epostsvar || [];
  $('es-antall').textContent = String(liste.length);
  $('es-tom').hidden = liste.length > 0;
  $('es-tabell').hidden = liste.length === 0;
  $('es-liste').replaceChildren(...liste.map((r) => el('tr', {}, el('td', { text: formaterTidspunkt(r.mottatt) }), el('td', { text: r.firma || '' }), el('td', { text: r.fraNavn ? `${r.fraNavn} <${r.fra}>` : r.fra }), el('td', { text: r.emne }), el('td', { text: epostsvarStatusTekst(r) }))));
}

// ---------- hente og logge inn ----------

function visAlt() {
  $('st-epost').textContent = data.epostPa ? 'på' : 'av';
  $('st-epost-fra').textContent = data.epostFra ? `(fra ${data.epostFra})` : '';
  $('st-utringing').textContent = data.utringing?.pa ? 'på' : 'av';
  if (data.nettside) {
    $('st-nettside').href = data.nettside;
    $('st-nettside').textContent = data.nettside.replace(/^https?:\/\//, '');
  }
  visKunder();
  visUtboks();
  visRinging();
  visEpostsvar();
  visUtringing();
}

async function hent(forsteGang = true) {
  melding('side-feil', '');
  const { status, data: d } = await api('GET', '/api/oversyn');
  if (status === 200 && d?.ok === true) {
    data = d;
    visAlt();
    visSkjerm('oversyn');
    return;
  }
  if (status === 401) {
    visSkjerm('inn');
    return;
  }
  if (forsteGang) visSkjerm('inn');
  melding('side-feil', feilFra(status, d).melding, true);
}

$('inn-skjema').addEventListener('submit', async (h) => {
  h.preventDefault();
  const felt = $('passord');
  melding('inn-varsel', '');
  if (!felt.value) {
    melding('inn-varsel', 'Skriv passordet.', true);
    felt.focus();
    return;
  }
  $('inn-knapp').disabled = true;
  const { status, data: d, ventSek } = await api('POST', '/api/logg-inn', { passord: felt.value });
  $('inn-knapp').disabled = false;
  const svar = innloggingsFeil(status, d, ventSek);
  felt.value = '';
  if (svar.slag === 'inn') {
    await hent();
    return;
  }
  melding('inn-varsel', svar.tekst, true);
  felt.focus();
});

$('logg-ut').addEventListener('click', async () => {
  await api('POST', '/api/logg-ut');
  data = null;
  visSkjerm('inn');
});
$('hent').addEventListener('click', () => hent(false));

hent();
