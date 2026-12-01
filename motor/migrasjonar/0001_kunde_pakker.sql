-- 1.12.2026: kunde-tabellen fikk nye pakker (ringer, epost, begge) og kolonnene agent_id og epost_kode.
-- Ingen kunder fantes ennå, så tabellen lages på nytt.
DROP TABLE IF EXISTS kunde;
CREATE TABLE kunde (
  id                    TEXT PRIMARY KEY,
  opprettet             TEXT NOT NULL,
  oppdatert             TEXT NOT NULL,
  kode                  TEXT NOT NULL UNIQUE,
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
  stripe_okt_id         TEXT NOT NULL DEFAULT '',
  periode_til           TEXT NOT NULL DEFAULT '',
  oppsett               TEXT NOT NULL DEFAULT '',
  oppsett_mottatt       TEXT NOT NULL DEFAULT '',
  notat                 TEXT NOT NULL DEFAULT '',
  agent_id              TEXT NOT NULL DEFAULT '',
  epost_kode            TEXT NOT NULL DEFAULT ''
);
CREATE UNIQUE INDEX IF NOT EXISTS kunde_okt ON kunde (stripe_okt_id) WHERE stripe_okt_id <> '';
CREATE INDEX IF NOT EXISTS kunde_abonnement ON kunde (stripe_abonnement_id);
CREATE INDEX IF NOT EXISTS kunde_stripe ON kunde (stripe_kunde_id);
CREATE UNIQUE INDEX IF NOT EXISTS kunde_epost_kode ON kunde (epost_kode) WHERE epost_kode <> '';
