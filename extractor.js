// Report sections 5.3.2 and 5.3.3 - information extraction and candidate profile.
// Extracts skills, education, experience and designation, then embeds the resume.
// This is rule/dictionary based extraction. Do not call it spaCy NER in the report.
const { findSkills } = require("./job-match");
const { preprocess } = require("./preprocess");
const { embed } = require("./embeddings");

const EDUCATION_LINE = /\b(university|college|institute|school of|b\.?\s?tech|b\.?e\b|bachelor|b\.?sc|bca|m\.?\s?tech|m\.?sc|mca|master|mba|diploma)\b/i;
const DESIGNATION =
  /\b(?:software|web|full[- ]stack|front[- ]end|back[- ]end|mobile|data|machine learning|ml|devops|qa|ui\/ux|product|business|marketing|research)\s+(?:engineer|developer|analyst|scientist|designer|intern|manager|associate)\b/gi;

function extractEducation(text) {
  const lines = text.split(/\r?\n/).map(l => l.trim()).filter(l => l && l.length <= 150);
  return [...new Set(lines.filter(l => EDUCATION_LINE.test(l)))].slice(0, 3);
}

// Largest "N years" style figure in the resume. Internship mentions count as 0.5.
function extractExperienceYears(text) {
  const years = [...text.matchAll(/(\d+(?:\.\d+)?)\+?\s*(?:years?|yrs?)\b/gi)]
    .map(match => parseFloat(match[1]))
    .filter(n => n > 0 && n <= 40);
  if (years.length) return Math.max(...years);
  return /\bintern(?:ship)?\b/i.test(text) ? 0.5 : 0;
}

function extractDesignations(text) {
  return [...new Set((text.match(DESIGNATION) || []).map(d => d.toLowerCase()))].slice(0, 3);
}

async function buildProfile(text, preferences = {}) {
  const pre = preprocess(text);
  return {
    skills: findSkills(text),
    education: extractEducation(text),
    experienceYears: extractExperienceYears(text),
    designations: extractDesignations(text),
    preferredRole: preferences.preferredRole || "",
    location: preferences.location || "",
    // Transformer models use word order, so embed the cleaned sentence text
    // rather than the stop-word-free stems.
    embedding: await embed(pre.clean),
  };
}

module.exports = { buildProfile };
