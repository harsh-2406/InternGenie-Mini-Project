// Report sections 5.4 and 8.6 - database for user profiles and job postings.
// SQLite is a single file with no server to install. It stores only derived data
// (skills, education lines, years, scores). Raw resume text and names are not stored.
const Database = require("better-sqlite3");
const fs = require("node:fs");
const path = require("node:path");

fs.mkdirSync(path.join(__dirname, "data"), { recursive: true });
const db = new Database(path.join(__dirname, "data", "interngenie.db"));
db.pragma("journal_mode = WAL");

db.exec(`
CREATE TABLE IF NOT EXISTS profiles (
  id TEXT PRIMARY KEY, created_at TEXT, skills TEXT, education TEXT,
  experience_years REAL, designations TEXT, preferred_role TEXT, location TEXT, resume_score INTEGER
);
CREATE TABLE IF NOT EXISTS jobs (
  url TEXT PRIMARY KEY, title TEXT, company TEXT, location TEXT, level TEXT,
  required_years REAL, skills TEXT, embedding TEXT, fetched_at TEXT
);
CREATE TABLE IF NOT EXISTS recommendations (
  profile_id TEXT, job_url TEXT, job_title TEXT, company TEXT, location TEXT, rank INTEGER,
  similarity REAL, overlap REAL, experience REAL, preference REAL, match_percent INTEGER,
  label TEXT, matches TEXT, skill_gap TEXT, reason TEXT, manual_label TEXT,
  PRIMARY KEY (profile_id, job_url)
);`);

// Retention: delete user-derived rows after 30 days and stale jobs after 14 days.
const day = 24 * 60 * 60 * 1000;
db.prepare("DELETE FROM recommendations WHERE profile_id IN (SELECT id FROM profiles WHERE created_at < ?)")
  .run(new Date(Date.now() - 30 * day).toISOString());
db.prepare("DELETE FROM profiles WHERE created_at < ?").run(new Date(Date.now() - 30 * day).toISOString());
db.prepare("DELETE FROM jobs WHERE fetched_at < ?").run(new Date(Date.now() - 14 * day).toISOString());

const upsertJob = db.prepare(`
INSERT INTO jobs (url, title, company, location, level, required_years, skills, embedding, fetched_at)
VALUES (@url, @title, @company, @location, @level, @requiredYears, @skills, @embedding, @fetchedAt)
ON CONFLICT(url) DO UPDATE SET title=excluded.title, company=excluded.company, location=excluded.location,
  level=excluded.level, required_years=excluded.required_years, skills=excluded.skills,
  embedding=excluded.embedding, fetched_at=excluded.fetched_at`);

function upsertJobs(listings) {
  const fetchedAt = new Date().toISOString();
  db.transaction(items => {
    for (const l of items) {
      upsertJob.run({
        url: l.url, title: l.title, company: l.company, location: l.location, level: l.level,
        requiredYears: l.requiredYears, skills: JSON.stringify(l.skills),
        embedding: JSON.stringify(l.embedding), fetchedAt,
      });
    }
  })(listings);
}

function loadJobs() {
  return db.prepare("SELECT * FROM jobs").all().map(row => ({
    url: row.url, title: row.title, company: row.company, location: row.location, level: row.level,
    requiredYears: row.required_years, skills: JSON.parse(row.skills), embedding: JSON.parse(row.embedding),
  }));
}

function saveProfile(id, profile, resumeScore) {
  db.prepare(`INSERT INTO profiles (id, created_at, skills, education, experience_years, designations,
    preferred_role, location, resume_score) VALUES (?,?,?,?,?,?,?,?,?)`).run(
    id, new Date().toISOString(), JSON.stringify(profile.skills), JSON.stringify(profile.education),
    profile.experienceYears, JSON.stringify(profile.designations), profile.preferredRole,
    profile.location, resumeScore
  );
}

function saveRecommendations(profileId, jobs) {
  const insert = db.prepare(`INSERT OR REPLACE INTO recommendations (profile_id, job_url, job_title, company,
    location, rank, similarity, overlap, experience, preference, match_percent, label, matches, skill_gap, reason)
    VALUES (@profileId,@url,@title,@company,@location,@rank,@similarity,@overlap,@experience,@preference,
    @matchPercent,@label,@matches,@skillGap,@reason)`);
  db.transaction(items => {
    items.forEach((job, index) => insert.run({
      profileId, url: job.url, title: job.title, company: job.company, location: job.location,
      rank: index + 1, ...job.features, matchPercent: job.matchPercent, label: job.label,
      matches: JSON.stringify(job.matches), skillGap: JSON.stringify(job.skillGap), reason: job.reason,
    }));
  })(jobs);
}

function getRecommendations(profileId) {
  return db.prepare("SELECT * FROM recommendations WHERE profile_id = ? ORDER BY rank").all(profileId);
}

// Rows for hand-labeling, used to train the Random Forest.
function exportTrainingRows() {
  return db.prepare(`SELECT profile_id, job_url, job_title, company, similarity, overlap, experience,
    preference, label AS predicted FROM recommendations`).all();
}

module.exports = { upsertJobs, loadJobs, saveProfile, saveRecommendations, getRecommendations, exportTrainingRows };
