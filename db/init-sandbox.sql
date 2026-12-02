-- Extra databases created on the first Postgres init of a fresh volume (see docker-compose.yml).
-- goals_sandbox: local development data (./dev.sh). goals_test: server integration tests
-- (npm run test:integration), which truncate tables and so only ever run against *_test.
-- Existing volumes are not re-initialised; ./dev.sh creates any missing database itself.
CREATE DATABASE goals_sandbox OWNER goals;
CREATE DATABASE goals_test OWNER goals;
