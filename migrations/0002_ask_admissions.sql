CREATE TABLE ask_admissions (
  request_id TEXT PRIMARY KEY NOT NULL,
  challenge_digest TEXT NOT NULL UNIQUE CHECK (length(challenge_digest) = 64),
  visitor_digest TEXT NOT NULL CHECK (length(visitor_digest) = 64),
  accepted_at INTEGER NOT NULL CHECK (accepted_at >= 0)
) STRICT;

CREATE INDEX ask_admissions_by_time ON ask_admissions (accepted_at);
CREATE INDEX ask_admissions_by_visitor_time ON ask_admissions (visitor_digest, accepted_at);
