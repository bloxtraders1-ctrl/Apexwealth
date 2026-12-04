CREATE TABLE IF NOT EXISTS site_announcement (
 slot INTEGER PRIMARY KEY CHECK(slot=1),
 id TEXT NOT NULL,
 message TEXT NOT NULL CHECK(length(message) BETWEEN 1 AND 600),
 published_at INTEGER NOT NULL,
 published_by TEXT NOT NULL
);
