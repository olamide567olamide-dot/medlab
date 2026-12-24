ALTER TABLE profiles
  ADD COLUMN IF NOT EXISTS region text;

CREATE INDEX IF NOT EXISTS profiles_region_idx ON profiles(region);
