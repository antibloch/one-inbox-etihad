CREATE TABLE IF NOT EXISTS plots (
  code text PRIMARY KEY, block text NOT NULL, area text NOT NULL, status text NOT NULL
);
CREATE TABLE IF NOT EXISTS owners (
  plot_code text PRIMARY KEY REFERENCES plots, name text NOT NULL
);
CREATE TABLE IF NOT EXISTS dealers (
  name text PRIMARY KEY, firm text NOT NULL
);
CREATE TABLE IF NOT EXISTS dues (
  plot_code text PRIMARY KEY REFERENCES plots, installments_due integer NOT NULL, outstanding_pkr integer NOT NULL
);
CREATE TABLE IF NOT EXISTS records (
  id uuid PRIMARY KEY, department text NOT NULL, type text NOT NULL, fields jsonb NOT NULL,
  source text NOT NULL, evidence text NOT NULL, approved_by text NOT NULL,
  approved_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE records ADD COLUMN IF NOT EXISTS intake_key text;
WITH legacy AS (
  SELECT id, encode(sha256(convert_to(source, 'UTF8')), 'hex') || ':' || type || ':' ||
    row_number() OVER (PARTITION BY source, type ORDER BY approved_at, id) AS key
  FROM records
)
UPDATE records SET intake_key = legacy.key FROM legacy
WHERE records.id = legacy.id AND records.intake_key IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS records_intake_key ON records (intake_key);

INSERT INTO plots VALUES
  ('A-118','A','5 marla','available'),
  ('A-133','A','5 marla','booked'),
  ('B-117','B','10 marla','booked'),
  ('D-207','D','10 marla','booked')
ON CONFLICT DO NOTHING;

INSERT INTO owners VALUES ('A-133','Demo Owner A'),('B-117','Zubair Ahmed'),('D-207','Mariam Noor')
ON CONFLICT DO NOTHING;

INSERT INTO dealers VALUES ('Imran','Rehmat Estate'),('Demo Dealer','Cedar Realty')
ON CONFLICT DO NOTHING;

INSERT INTO dues VALUES ('A-133',0,0),('B-117',3,260000),('D-207',1,85000)
ON CONFLICT DO NOTHING;
