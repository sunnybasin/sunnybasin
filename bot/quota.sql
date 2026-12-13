CREATE TABLE IF NOT EXISTS quota_sessions (
 id INTEGER PRIMARY KEY AUTOINCREMENT, guild TEXT NOT NULL, member TEXT NOT NULL,
 started INTEGER NOT NULL, ended INTEGER, status TEXT NOT NULL DEFAULT 'active',
 description TEXT, proof_link TEXT, review_message TEXT, reviewer TEXT, reviewed INTEGER, reason TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS quota_one_active ON quota_sessions(guild,member) WHERE status='active';
CREATE INDEX IF NOT EXISTS quota_member ON quota_sessions(guild,member,status);
CREATE UNIQUE INDEX IF NOT EXISTS quota_one_open ON quota_sessions(guild,member) WHERE status IN ('active','stopped','submitting');
CREATE TABLE IF NOT EXISTS quota_audit (id INTEGER PRIMARY KEY AUTOINCREMENT,guild TEXT NOT NULL,member TEXT NOT NULL,actor TEXT NOT NULL,delta INTEGER NOT NULL,action TEXT NOT NULL,reason TEXT NOT NULL,created INTEGER NOT NULL);
