CREATE TABLE simulated_reader (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  pulses INTEGER NOT NULL CHECK (pulses >= 0)
) STRICT;
INSERT INTO simulated_reader VALUES (1, 0);
