-- Optional irreversible cleanup of previous version's stored histories and links.
DROP TABLE IF EXISTS message_history;
DROP TABLE IF EXISTS links;
UPDATE settings SET role=NULL;
UPDATE jobs SET message='' WHERE status IN ('sent','failed','cancelled');
