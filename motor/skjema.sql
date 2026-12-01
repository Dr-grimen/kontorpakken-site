-- Kontorpakken-motoren – Cloudflare D1 (SQLite). Vi lagrer bare det som trengs. Ingen samtaletekst, ingen lyd.
-- Alle tidspunkt er ISO 8601 i UTC. Telefonnumre lagres som +47XXXXXXXX.

CREATE TABLE IF NOT EXISTS migrasjon (
  navn  TEXT PRIMARY KEY,
  kjort TEXT NOT NULL
);

-- En bedrift som har bestilt og betalt (checkout.session.completed fra Stripe).
CREATE TABLE IF NOT EXISTS kunde (
  id                    TEXT PRIMARY KEY,
  opprettet             TEXT NOT NULL,
  oppdatert             TEXT NOT NULL,
  kode                  TEXT NOT NULL UNIQUE,     -- hemmelig kode i oppsett-lenken i velkomst-e-posten
  firma                 TEXT NOT NULL DEFAULT '',
  kontakt               TEXT NOT NULL DEFAULT '',
  epost                 TEXT NOT NULL DEFAULT '',
  telefon               TEXT NOT NULL DEFAULT '',
  orgnr                 TEXT NOT NULL DEFAULT '',
  pakke                 TEXT NOT NULL CHECK (pakke IN ('ringer', 'epost', 'begge')),
  status                TEXT NOT NULL DEFAULT 'ny'
                        CHECK (status IN ('ny', 'oppsett_mottatt', 'aktiv', 'betaling_feilet', 'stoppet')),
  stripe_kunde_id       TEXT NOT NULL DEFAULT '',
  stripe_abonnement_id  TEXT NOT NULL DEFAULT '',
  stripe_okt_id         TEXT NOT NULL DEFAULT '',  -- checkout-økten som laget kunden (idempotens)
  periode_til           TEXT NOT NULL DEFAULT '',
  oppsett               TEXT NOT NULL DEFAULT '',  -- JSON fra oppsettskjemaet
  oppsett_mottatt       TEXT NOT NULL DEFAULT '',
  notat                 TEXT NOT NULL DEFAULT '',
  agent_id              TEXT NOT NULL DEFAULT '',  -- Ringeren til kunden hos ElevenLabs (lages når kunden blir «klar»)
  epost_kode            TEXT NOT NULL DEFAULT ''   -- E-postsvareren: svar-<kode>@svar.dataindokalo.site
);
CREATE UNIQUE INDEX IF NOT EXISTS kunde_okt ON kunde (stripe_okt_id) WHERE stripe_okt_id <> '';
CREATE INDEX IF NOT EXISTS kunde_abonnement ON kunde (stripe_abonnement_id);
CREATE INDEX IF NOT EXISTS kunde_stripe ON kunde (stripe_kunde_id);

-- Hver betalte faktura (invoice.paid). Én kvittering per faktura.
CREATE TABLE IF NOT EXISTS betaling (
  id                 TEXT PRIMARY KEY,
  kunde_id           TEXT NOT NULL,
  stripe_faktura_id  TEXT NOT NULL UNIQUE,
  betalt             TEXT NOT NULL,
  belop_ore          INTEGER NOT NULL,
  periode_fra        TEXT NOT NULL DEFAULT '',
  periode_til        TEXT NOT NULL DEFAULT '',
  lenke              TEXT NOT NULL DEFAULT '',
  nummer             TEXT NOT NULL DEFAULT ''
);

-- Stripe-hendelser vi har tatt imot (idempotens: samme hendelse to ganger gjør ingenting).
CREATE TABLE IF NOT EXISTS hending (
  id       TEXT PRIMARY KEY,
  type     TEXT NOT NULL,
  mottatt  TEXT NOT NULL
);

-- Alle e-poster vi sender. status 'sendt' eller 'feil' (med grunn). Innholdet slettes etter 30 dager.
CREATE TABLE IF NOT EXISTS utboks (
  id        TEXT PRIMARY KEY,
  opprettet TEXT NOT NULL,
  til       TEXT NOT NULL,
  emne      TEXT NOT NULL,
  tekst     TEXT NOT NULL,
  html      TEXT NOT NULL DEFAULT '',
  status    TEXT NOT NULL DEFAULT 'venter' CHECK (status IN ('venter', 'sendt', 'feil')),
  feil      TEXT NOT NULL DEFAULT '',
  sendt     TEXT NOT NULL DEFAULT '',
  kunde_id  TEXT NOT NULL DEFAULT '',
  slettes   TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS utboks_status ON utboks (status, opprettet);

-- Bedrifter Erik skal ringe (eller har ringt). Aldri samtaletekst: bare hvem, når og utfallet.
CREATE TABLE IF NOT EXISTS utringing (
  id            TEXT PRIMARY KEY,
  opprettet     TEXT NOT NULL,
  oppdatert     TEXT NOT NULL,
  til           TEXT NOT NULL,
  firma         TEXT NOT NULL DEFAULT '',
  kontakt       TEXT NOT NULL DEFAULT '',
  status        TEXT NOT NULL DEFAULT 'planlagt' CHECK (status IN ('planlagt', 'ringer', 'ferdig', 'feil')),
  resultat      TEXT NOT NULL DEFAULT '',
  notat         TEXT NOT NULL DEFAULT '',
  epost         TEXT NOT NULL DEFAULT '',
  onsker        TEXT NOT NULL DEFAULT '',
  samtale_id    TEXT NOT NULL DEFAULT '',
  ringt         TEXT NOT NULL DEFAULT '',
  varighet_sek  INTEGER NOT NULL DEFAULT 0,
  epost_sendt   TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS utringing_status ON utringing (status, opprettet);

-- Innloggingsforsøk per sted (bare en kode av IP-adressen), så passordet ikke kan gjettes i stor stil.
CREATE TABLE IF NOT EXISTS forsok (
  ip_hash  TEXT PRIMARY KEY,
  antall   INTEGER NOT NULL DEFAULT 0,
  forst    TEXT NOT NULL
);

-- Ringeren: samtaler på vegne av kundene (ikke Erik sine salgssamtaler, de ligger i utringing).
CREATE TABLE IF NOT EXISTS ringing (
  id            TEXT PRIMARY KEY,
  kunde_id      TEXT NOT NULL,
  opprettet     TEXT NOT NULL,
  oppdatert     TEXT NOT NULL,
  til           TEXT NOT NULL,
  navn          TEXT NOT NULL DEFAULT '',
  grunn         TEXT NOT NULL DEFAULT '',   -- hva Ringeren skal si/spørre om
  status        TEXT NOT NULL DEFAULT 'planlagt' CHECK (status IN ('planlagt', 'ringer', 'ferdig', 'feil')),
  resultat      TEXT NOT NULL DEFAULT '',
  notat         TEXT NOT NULL DEFAULT '',
  samtale_id    TEXT NOT NULL DEFAULT '',
  ringt         TEXT NOT NULL DEFAULT '',
  varighet_sek  INTEGER NOT NULL DEFAULT 0,
  epost_sendt   TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS ringing_kunde ON ringing (kunde_id, opprettet);
CREATE INDEX IF NOT EXISTS ringing_status ON ringing (status, ringt);

-- E-postsvareren: innkommende e-poster og utkastene vi sendte kunden. Innholdet slettes etter 30 dager.
CREATE TABLE IF NOT EXISTS epostsvar (
  id        TEXT PRIMARY KEY,
  kunde_id  TEXT NOT NULL,
  mottatt   TEXT NOT NULL,
  fra       TEXT NOT NULL DEFAULT '',
  fra_navn  TEXT NOT NULL DEFAULT '',
  emne      TEXT NOT NULL DEFAULT '',
  tekst     TEXT NOT NULL DEFAULT '',
  utkast    TEXT NOT NULL DEFAULT '',
  status    TEXT NOT NULL DEFAULT 'utkast_sendt' CHECK (status IN ('utkast_sendt', 'feil')),
  feil      TEXT NOT NULL DEFAULT '',
  slettes   TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS epostsvar_kunde ON epostsvar (kunde_id, mottatt);
