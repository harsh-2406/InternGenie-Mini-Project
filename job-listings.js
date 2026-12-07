// Report sections 5.3.4, 5.3.5 and 8.4 - similarity, classification and ranking.
// Fetches the Jobicy feed, embeds each listing once (Sentence-BERT), stores jobs in
// the database, and ranks them against a candidate profile.
const { findSkills } = require("./job-match");
const { clean, fillDefaults } = require("./preprocess");
const { embed, cosine, normalizeSimilarity } = require("./embeddings");
const { classify } = require("./classifier");
const { matchScore, meanFeatures, explain } = require("./explain");
const db = require("./db");

const FEED_URL = "https://jobicy.com/api/jobs?count=100";
const CACHE_MS = 60 * 60 * 1000;
const MIN_SCORE = 0.25; // the "match score acceptable?" check in the flowchart
const MAX_RESULTS = 20;
const EARLY_CAREER = /\b(intern|internship|junior|entry[ -]level|graduate)\b/i;
const LEVEL_YEARS = [[/intern|entry|junior|graduate/i, 0], [/mid/i, 3], [/senior|lead|principal/i, 5]];
let cachedFeed;

// Accept only Jobicy listing links because these URLs become clickable in the browser.
function canonicalUrl(value) {
  try {
    const url = new URL(value);
    if (url.origin === "https://jobicy.com" && url.pathname.startsWith("/jobs/")) return url.href;
  } catch {
    // Skip entries with no valid listing URL.
  }
  return null;
}

// Minimum experience: an explicit "N years" in the text, else a guess from the level.
function requiredYears(job, text) {
  const explicit = text.match(/(\d{1,2})\+?\s*(?:years?|yrs?)/i);
  if (explicit) return Math.min(Number(explicit[1]), 10);
  const level = `${job.jobTitle} ${job.jobLevel}`;
  for (const [pattern, years] of LEVEL_YEARS) if (pattern.test(level)) return years;
  return 0;
}

function prepareListing(raw) {
  const job = fillDefaults(raw);
  const url = job && canonicalUrl(raw.url);
  if (!url) return null;
  const text = `${job.jobTitle}. ${clean(`${job.jobExcerpt} ${job.jobDescription}`)}`.slice(0, 2000);
  return {
    url,
    title: job.jobTitle,
    company: job.companyName,
    location: job.jobGeo,
    level: job.jobLevel,
    requiredYears: requiredYears(job, text),
    skills: findSkills(text),
    text,
  };
}

async function fetchListings() {
  const response = await fetch(FEED_URL, { signal: AbortSignal.timeout(5000) });
  if (!response.ok) throw new Error(`Jobicy returned HTTP ${response.status}`);
  const { jobs } = await response.json();
  if (!Array.isArray(jobs)) throw new Error("Jobicy response has no jobs array");

  const known = new Map(db.loadJobs().map(job => [job.url, job]));
  const prepared = new Map();
  for (const raw of jobs) {
    const listing = prepareListing(raw);
    if (!listing || prepared.has(listing.url)) continue;
    // Reuse the stored embedding so each listing is embedded only once.
    listing.embedding = known.get(listing.url)?.embedding ?? (await embed(listing.text));
    prepared.set(listing.url, listing);
  }
  const list = [...prepared.values()];
  db.upsertJobs(list);
  return list;
}

function getListings() {
  if (!cachedFeed || Date.now() >= cachedFeed.expiresAt) {
    cachedFeed = {
      expiresAt: Date.now() + CACHE_MS,
      listings: fetchListings().catch(error => {
        console.warn("Job listings unavailable, using stored jobs:", error.message);
        const stored = db.loadJobs();
        return stored.length ? stored : null;
      }),
    };
  }
  return cachedFeed.listings;
}

// Call at startup so the first upload does not wait for the model and feed.
function warmUp() {
  getListings().catch(() => {});
}

function preferenceFit(profile, job) {
  let fit = 0;
  const role = profile.preferredRole.toLowerCase().split(/\s+/).filter(w => w.length > 2);
  if (role.length && role.some(word => job.title.toLowerCase().includes(word))) fit += 0.5;
  const place = profile.location.toLowerCase();
  const jobPlace = job.location.toLowerCase();
  if (place && (jobPlace.includes(place) || /anywhere|worldwide|global/.test(jobPlace))) fit += 0.5;
  return fit;
}

const round = n => Math.round(n * 1000) / 1000;

async function recommendJobs(profile) {
  const listings = await getListings();
  if (!listings) return { status: "unavailable", jobs: [] };

  const mine = new Set(profile.skills);
  const rows = listings.map(job => {
    const matches = job.skills.filter(skill => mine.has(skill));
    const missing = job.skills.filter(skill => !mine.has(skill));
    const features = {
      similarity: normalizeSimilarity(cosine(profile.embedding, job.embedding)),
      overlap: job.skills.length ? matches.length / job.skills.length : 0,
      experience: job.requiredYears <= 0 ? 1 : Math.min(1, profile.experienceYears / job.requiredYears),
      preference: preferenceFit(profile, job),
    };
    return {
      job, matches, missing, features,
      score: matchScore(features),
      earlyCareer: EARLY_CAREER.test(`${job.title} ${job.level}`),
    };
  });

  const baseline = meanFeatures(rows.map(r => r.features));
  const jobs = rows
    .filter(r => r.score >= MIN_SCORE)
    .sort((a, b) => b.score - a.score || Number(b.earlyCareer) - Number(a.earlyCareer))
    .slice(0, MAX_RESULTS)
    .map(r => {
      const label = classify(r.features);
      const { contributions, reason } = explain(r.features, baseline, r.matches, profile);
      return {
        url: r.job.url, title: r.job.title, company: r.job.company,
        location: r.job.location, level: r.job.level, earlyCareer: r.earlyCareer,
        matchPercent: Math.round(r.score * 100), label,
        matches: r.matches,
        // Skill-gap branch: for jobs below "Strong", list skills to acquire.
        skillGap: label === "Strong" ? [] : r.missing.slice(0, 5),
        features: {
          similarity: round(r.features.similarity), overlap: round(r.features.overlap),
          experience: round(r.features.experience), preference: round(r.features.preference),
        },
        contributions, reason,
      };
    });
  return { status: "ok", jobs };
}

module.exports = { recommendJobs, warmUp };
