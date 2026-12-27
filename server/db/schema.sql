-- Ride Her Way: PostgreSQL schema. Safe to run more than once.
CREATE TABLE IF NOT EXISTS users (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name            text NOT NULL CHECK (length(name) BETWEEN 2 AND 80),
  email           text NOT NULL UNIQUE CHECK (email = lower(email)),
  phone           text NOT NULL,
  password_hash   text NOT NULL,
  role            text NOT NULL CHECK (role IN ('passenger','driver','admin')),
  contact_name    text,                       -- emergency contact
  contact_phone   text,
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash      text PRIMARY KEY,           -- only a hash is stored, never the cookie itself
  user_id         uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at      timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions(user_id);

CREATE TABLE IF NOT EXISTS drivers (
  user_id         uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  licence_number  text UNIQUE,
  plate           text UNIQUE,
  car_model       text,
  car_color       text,
  status          text NOT NULL DEFAULT 'unsubmitted'
                  CHECK (status IN ('unsubmitted','pending','approved','rejected')),
  review_note     text,
  submitted_at    timestamptz,
  reviewed_at     timestamptz,
  reviewed_by     uuid REFERENCES users(id),
  online          boolean NOT NULL DEFAULT false,
  lat             double precision,
  lng             double precision,
  located_at      timestamptz,
  CHECK (NOT online OR status = 'approved')   -- an unapproved driver can never be online
);

CREATE TABLE IF NOT EXISTS driver_documents (
  driver_id       uuid NOT NULL REFERENCES drivers(user_id) ON DELETE CASCADE,
  kind            text NOT NULL CHECK (kind IN ('selfie','licence')),
  mime            text NOT NULL,
  data            bytea NOT NULL,
  uploaded_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (driver_id, kind)
);

CREATE TABLE IF NOT EXISTS places (
  id              serial PRIMARY KEY,
  name            text NOT NULL UNIQUE,
  area            text NOT NULL,
  lat             double precision NOT NULL,
  lng             double precision NOT NULL
);

CREATE TABLE IF NOT EXISTS rides (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  passenger_id    uuid NOT NULL REFERENCES users(id),
  driver_id       uuid REFERENCES drivers(user_id),
  pickup_id       integer NOT NULL REFERENCES places(id),
  dropoff_id      integer NOT NULL REFERENCES places(id),
  ride_type       text NOT NULL CHECK (ride_type IN ('standard','comfort','family')),
  distance_km     double precision NOT NULL,
  fare            integer NOT NULL CHECK (fare > 0),
  pin             text NOT NULL,
  share_token     text NOT NULL UNIQUE,
  status          text NOT NULL DEFAULT 'requested'
                  CHECK (status IN ('requested','accepted','arrived','ongoing','completed','cancelled')),
  cancelled_by    uuid REFERENCES users(id),
  requested_at    timestamptz NOT NULL DEFAULT now(),
  accepted_at     timestamptz,
  completed_at    timestamptz,
  CHECK (pickup_id <> dropoff_id)
);
-- The database itself guarantees one live ride per person, even if two requests race.
CREATE UNIQUE INDEX IF NOT EXISTS one_live_ride_per_passenger ON rides(passenger_id)
  WHERE status IN ('requested','accepted','arrived','ongoing');
CREATE UNIQUE INDEX IF NOT EXISTS one_live_ride_per_driver ON rides(driver_id)
  WHERE status IN ('accepted','arrived','ongoing');
CREATE INDEX IF NOT EXISTS rides_open_idx ON rides(requested_at) WHERE status = 'requested';

CREATE TABLE IF NOT EXISTS ride_events (
  id              bigserial PRIMARY KEY,
  ride_id         uuid NOT NULL REFERENCES rides(id) ON DELETE CASCADE,
  status          text NOT NULL,
  actor_id        uuid REFERENCES users(id),
  at              timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ride_events_ride_idx ON ride_events(ride_id);

CREATE TABLE IF NOT EXISTS ratings (
  ride_id         uuid PRIMARY KEY REFERENCES rides(id) ON DELETE CASCADE,
  driver_id       uuid NOT NULL REFERENCES drivers(user_id),
  stars           integer NOT NULL CHECK (stars BETWEEN 1 AND 5),
  comment         text,
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ratings_driver_idx ON ratings(driver_id);

CREATE TABLE IF NOT EXISTS favourites (
  passenger_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  driver_id       uuid NOT NULL REFERENCES drivers(user_id) ON DELETE CASCADE,
  created_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (passenger_id, driver_id)
);

CREATE TABLE IF NOT EXISTS sos_alerts (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ride_id         uuid NOT NULL REFERENCES rides(id),
  user_id         uuid NOT NULL REFERENCES users(id),
  lat             double precision,
  lng             double precision,
  created_at      timestamptz NOT NULL DEFAULT now(),
  resolved_at     timestamptz,
  resolved_by     uuid REFERENCES users(id)
);

CREATE OR REPLACE VIEW driver_cards AS
SELECT d.user_id AS id, u.name, d.car_model, d.car_color, d.plate, d.status, d.online, d.lat, d.lng,
       (SELECT round(avg(stars),1)::float8 FROM ratings r WHERE r.driver_id = d.user_id) AS rating,
       (SELECT count(*)::int FROM ratings r WHERE r.driver_id = d.user_id) AS rating_count,
       (SELECT count(*)::int FROM rides r WHERE r.driver_id = d.user_id AND r.status = 'completed') AS trips,
       EXISTS (SELECT 1 FROM rides r WHERE r.driver_id = d.user_id AND r.status IN ('accepted','arrived','ongoing')) AS busy
FROM drivers d JOIN users u ON u.id = d.user_id;
