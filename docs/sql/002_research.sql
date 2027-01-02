BEGIN;
CREATE TABLE IF NOT EXISTS alexandria.research(
 library text PRIMARY KEY REFERENCES alexandria.libraries,
 version bigint NOT NULL DEFAULT 1,
 body text NOT NULL
);
REVOKE ALL ON alexandria.research FROM PUBLIC;
COMMIT;
