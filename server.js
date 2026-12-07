// Application entry point. Express serves the website and exposes the resume API.
const express = require("express");
const multer = require("multer");
const path = require("path");
const crypto = require("node:crypto");
const { readResume } = require("./resume-reader");
const { matchJob } = require("./job-match");
const { recommendJobs, warmUp } = require("./job-listings");
const { buildProfile } = require("./extractor");
const db = require("./db");

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.static(path.join(__dirname, "public")));

// One optional resume file plus up to four text fields:
// jobDescription, preferredRole, location, profileText (manual profile form).
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, fieldSize: 64 * 1024, fields: 4, files: 1 },
});

const ACTION_VERBS = new Set([
  "built", "led", "designed", "developed", "created", "managed", "implemented",
  "improved", "launched", "organized", "analyzed", "increased", "reduced",
  "delivered", "collaborated", "optimized", "automated", "wrote", "coordinated",
  "achieved", "founded", "presented", "mentored", "engineered", "deployed",
]);
const EMAIL = /[\w.+-]+@[\w-]+\.[\w.]+/;
const PHONE = /(\+?\d[\d\s().-]{8,}\d)/;

// ---- Resume scoring (unchanged from the current project) ----
function analyzeResume({ text, links, targets }) {
  const lower = text.toLowerCase();
  const words = lower.split(/\s+/).filter(Boolean);
  const wordCount = words.length;

  const breakdown = [];
  const suggestions = [];
  function add(label, points, max) {
    breakdown.push({ label, points, max });
  }

  let contact = 0;
  const contactLinks = [...targets];
  if (EMAIL.test(text) || contactLinks.some(link => /^mailto:/i.test(link) && EMAIL.test(link.slice(7).split("?")[0]))) contact += 5;
  else suggestions.push("Add a professional email address.");
  if (PHONE.test(text) || contactLinks.some(link => /^tel:/i.test(link) && PHONE.test(link.slice(4)))) contact += 5;
  else suggestions.push("Add a phone number.");
  const hasProfileLink = links.some(link => {
    const host = new URL(link).hostname.replace(/^www\./, "");
    return host === "linkedin.com" || host === "github.com";
  });
  if (hasProfileLink) contact += 5;
  else suggestions.push("Add your LinkedIn or GitHub link.");
  add("Contact info", contact, 15);

  const sections = [
    { name: "Education", regex: /education|university|college|b\.?tech|bachelor/ },
    { name: "Experience", regex: /experience|internship|work history|employment/ },
    { name: "Projects", regex: /projects?\b/ },
    { name: "Skills", regex: /skills|technologies|tools/ },
  ];
  let sectionPoints = 0;
  sections.forEach(function (s) {
    if (s.regex.test(lower)) sectionPoints += 10;
    else suggestions.push("Add a clear \"" + s.name + "\" section.");
  });
  add("Key sections", sectionPoints, 40);

  const verbsFound = new Set((lower.match(/\b\w+\b/g) || []).filter(word => ACTION_VERBS.has(word)));
  const verbPoints = Math.min(15, verbsFound.size * 3);
  if (verbsFound.size < 5) {
    suggestions.push("Use more action verbs like built, led, designed, improved.");
  }
  add("Action verbs", verbPoints, 15);

  const numbers = text.match(/\d+\s?%|\$\s?\d+|\d+\+|\b\d{2,}\b/g) || [];
  const numberPoints = Math.min(15, numbers.length * 3);
  if (numbers.length < 5) {
    suggestions.push("Quantify your achievements (e.g. \"improved speed by 30%\").");
  }
  add("Measurable results", numberPoints, 15);

  let lengthPoints = 7;
  if (wordCount >= 200 && wordCount <= 800) lengthPoints = 15;
  else if (wordCount < 200) {
    suggestions.push("Your resume looks short. Add more detail about projects and experience.");
  } else {
    suggestions.push("Your resume is long. Aim for one page for internships.");
  }
  add("Length", lengthPoints, 15);

  const score = breakdown.reduce(function (sum, b) { return sum + b.points; }, 0);
  return { score, breakdown, suggestions, wordCount, links };
}

const TEXT_FIELDS = ["jobDescription", "preferredRole", "location", "profileText"];
const FIELD_LIMITS = { jobDescription: 15000, preferredRole: 100, location: 100, profileText: 15000 };

app.post("/api/analyze", upload.single("resume"), async function (req, res, next) {
  const body = req.body || {};
  for (const key of TEXT_FIELDS) {
    const value = body[key];
    if (value !== undefined && (typeof value !== "string" || value.length > FIELD_LIMITS[key])) {
      return res.status(400).json({ error: `Invalid ${key}. Maximum ${FIELD_LIMITS[key]} characters.` });
    }
  }

  const manualText = (body.profileText || "").trim();
  if (!req.file && !manualText) {
    return res.status(400).json({ error: "Upload a resume or fill in the profile form." });
  }

  // Report 5.2: a resume file (PDF/DOCX/TXT) or a manually entered profile.
  let resume;
  if (req.file) {
    try {
      resume = await readResume(req.file);
    } catch (err) {
      if (err.message === "UNSUPPORTED") {
        return res.status(400).json({ error: "Unsupported file type. Use PDF, DOCX or TXT." });
      }
      return res.status(422).json({ error: "Could not open this resume. Try exporting a new, unlocked copy." });
    }
  } else {
    resume = { text: manualText, links: [], targets: new Set(), manual: true };
  }

  if (resume.text.trim().length < (resume.manual ? 20 : 50)) {
    return res.status(422).json({
      error: resume.manual
        ? "Enter a little more profile detail (skills, education, experience)."
        : "Could not read text from this file. If it is a scanned PDF, upload a text-based one.",
    });
  }

  try {
    const result = resume.manual
      ? { score: null, breakdown: [], suggestions: [], wordCount: resume.text.split(/\s+/).length, links: [] }
      : analyzeResume(resume);
    if (body.jobDescription?.trim()) result.jobMatch = matchJob(resume.text, body.jobDescription);

    // Recommendations can fail (model download, feed) without breaking resume scoring.
    try {
      const profile = await buildProfile(resume.text, {
        preferredRole: (body.preferredRole || "").trim(),
        location: (body.location || "").trim(),
      });
      result.profile = {
        skills: profile.skills, education: profile.education,
        experienceYears: profile.experienceYears, designations: profile.designations,
      };
      result.jobRecommendations = await recommendJobs(profile);
      if (result.jobRecommendations.jobs.length) {
        result.profileId = crypto.randomUUID();
        db.saveProfile(result.profileId, profile, result.score);
        db.saveRecommendations(result.profileId, result.jobRecommendations.jobs);
      }
    } catch (error) {
      console.warn("Recommendations unavailable:", error.message);
      result.jobRecommendations = { status: "unavailable", jobs: [] };
    }
    return res.json(result);
  } catch (err) {
    next(err);
  }
});

// Report 5.5: export the ranked list as a report (CSV). The profile id is a random UUID.
function csvCell(value) {
  let text = String(value ?? "");
  if (/^[=+\-@\t\r]/.test(text)) text = "'" + text; // block spreadsheet formula injection
  return `"${text.replace(/"/g, '""')}"`;
}

app.get("/api/export/:id", function (req, res) {
  if (!/^[0-9a-f-]{36}$/i.test(req.params.id)) return res.status(400).json({ error: "Invalid id." });
  const rows = db.getRecommendations(req.params.id);
  if (!rows.length) return res.status(404).json({ error: "No saved recommendations found." });

  const header = ["Rank", "Title", "Company", "Location", "Match %", "Category", "Matched skills", "Skills to learn", "Reason", "URL"];
  const lines = rows.map(r => [
    r.rank, r.job_title, r.company, r.location, r.match_percent, r.label,
    JSON.parse(r.matches).join("; "), JSON.parse(r.skill_gap).join("; "), r.reason, r.job_url,
  ].map(csvCell).join(","));
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", 'attachment; filename="interngenie-recommendations.csv"');
  res.send([header.map(csvCell).join(","), ...lines].join("\n"));
});

app.use(function (err, req, res, next) {
  if (err && err.code === "LIMIT_FILE_SIZE") {
    return res.status(413).json({ error: "File is too large. Max size is 5 MB." });
  }
  if (err instanceof multer.MulterError) {
    return res.status(400).json({ error: "Upload one resume and keep the text fields within their limits." });
  }
  console.error(err);
  res.status(500).json({ error: "Could not analyze the resume. Try again." });
});

app.listen(PORT, function () {
  console.log("InternGenie running at http://localhost:" + PORT);
  warmUp(); // load the S-BERT model and job feed in the background
});
