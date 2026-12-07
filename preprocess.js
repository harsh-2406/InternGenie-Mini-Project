// Report section 5.3.1 - Data pre-processing:
// text cleaning, stop-word removal, tokenization, stemming, and default values
// for missing or inconsistent job fields.

const STOP_WORDS = new Set(
  ("a an the and or but if of at by for with about against between into through during before after " +
    "above below to from up down in out on off over under again further then once here there when where " +
    "why how all any both each few more most other some such no nor not only own same so than too very " +
    "can will just should now is are was were be been being have has had do does did i me my we our you " +
    "your he she it its they them their what which who whom this that these those am as until while").split(" ")
);

// Remove HTML, entities, URLs and special characters. Keep + # . / so that
// "C++", "C#", "Node.js" and "CI/CD" survive.
function clean(text) {
  return String(text || "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&(?:nbsp|amp|quot|#\d+);/gi, " ")
    .replace(/https?:\/\/\S+|www\.\S+/gi, " ")
    .replace(/[^\w+#./\s-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tokenize(text) {
  return clean(text)
    .toLowerCase()
    .split(/\s+/)
    .map(t => t.replace(/^[.\-/]+|[.\-/]+$/g, ""))
    .filter(Boolean);
}

const IRREGULAR = { built: "build", led: "lead", wrote: "write", written: "write", ran: "run", made: "make", taught: "teach" };

// Light rule-based stemmer (the report allows "lemmatization/stemming").
function stem(word) {
  if (IRREGULAR[word]) return IRREGULAR[word];
  if (word.length <= 3 || /[.#+\d]/.test(word)) return word;
  if (word.endsWith("ies")) return word.slice(0, -3) + "y";
  if (/(sses|shes|ches|xes)$/.test(word)) return word.slice(0, -2);
  for (const suffix of ["ing", "ed"]) {
    if (word.endsWith(suffix) && word.length > suffix.length + 3) {
      const base = word.slice(0, -suffix.length);
      return /(.)\1$/.test(base) ? base.slice(0, -1) : base;
    }
  }
  if (word.endsWith("s") && !word.endsWith("ss") && !word.endsWith("us")) return word.slice(0, -1);
  return word;
}

function preprocess(text) {
  const cleaned = clean(text);
  const tokens = tokenize(text).filter(t => !STOP_WORDS.has(t));
  return { clean: cleaned, tokens, stems: tokens.map(stem) };
}

// Handle missing fields from the job feed. Returns null if the listing is unusable.
function fillDefaults(job) {
  if (!job || typeof job.jobTitle !== "string" || typeof job.companyName !== "string") return null;
  const str = (value, fallback) => (typeof value === "string" && value.trim() ? value : fallback);
  return {
    jobTitle: job.jobTitle,
    companyName: job.companyName,
    jobGeo: str(job.jobGeo, "Anywhere"),
    jobLevel: str(job.jobLevel, "Not specified"),
    jobExcerpt: str(job.jobExcerpt, ""),
    jobDescription: str(job.jobDescription, ""),
  };
}

module.exports = { clean, tokenize, stem, preprocess, fillDefaults };
