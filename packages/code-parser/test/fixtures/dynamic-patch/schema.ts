export const ddl = `CREATE TABLE orders (id text PRIMARY KEY, status text CHECK(status IN ('DRAFT','PENDING','ACTIVE','CANCELLED')));
CREATE TABLE accounts (id text PRIMARY KEY, name text, status text CHECK(status IN ('PENDING_VERIFICATION','ACTIVE')), sync_status text);`;
