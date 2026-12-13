CREATE TABLE IF NOT EXISTS quota_sessions (
 id INTEGER PRIMARY KEY AUTOINCREMENT, guild TEXT NOT NULL, member TEXT NOT NULL,
 started INTEGER NOT NULL, ended INTEGER, status TEXT NOT NULL DEFAULT 'active',
 description TEXT, proof_link TEXT, review_message TEXT, reviewer TEXT, reviewed INTEGER, reason TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS quota_one_active ON quota_sessions(guild,member) WHERE status='active';
CREATE INDEX IF NOT EXISTS quota_member ON quota_sessions(guild,member,status);
