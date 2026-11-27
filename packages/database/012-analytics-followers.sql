CREATE TABLE follower_samples (
  account_id text REFERENCES social_accounts ON DELETE CASCADE,
  day date NOT NULL,
  attempted_at timestamptz NOT NULL DEFAULT now(),
  observed_at timestamptz,
  value double precision CHECK(value>=0),
  PRIMARY KEY(account_id,day)
);
CREATE INDEX snapshots_observed ON snapshots(observed_at,publication_id)
  WHERE value IS NOT NULL AND availability='available';
