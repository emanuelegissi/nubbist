CREATE TABLE units (
  id        INTEGER PRIMARY KEY,
  parent_id INTEGER REFERENCES units(id) ON DELETE RESTRICT,
  name      TEXT NOT NULL,
  type      TEXT NOT NULL,
  staff     INTEGER NOT NULL DEFAULT 0 CHECK (staff >= 0),
  CHECK (parent_id IS NULL OR parent_id <> id)
);
CREATE INDEX units_parent_idx ON units(parent_id);

INSERT INTO units (id, parent_id, name, type, staff) VALUES
  (1, NULL, 'National headquarters', 'National', 120),
  (2, 1, 'Liguria', 'Region', 40),
  (3, 2, 'Genova', 'Command', 65),
  (4, 3, 'Centrale', 'Station', 35),
  (5, 3, 'Bolzaneto', 'Station', 20),
  (6, 3, 'Multedo', 'Station', 18),
  (7, 2, 'Savona', 'Command', 30),
  (8, 2, 'La Spezia', 'Command', 28),
  (9, 1, 'Sardegna', 'Region', 42),
  (10, 9, 'Sassari', 'Command', 36),
  (11, 10, 'Olbia', 'Station', 22);
