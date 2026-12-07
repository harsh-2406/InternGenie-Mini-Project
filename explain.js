// Report sections 5.3.5 and 8.5 - match score and SHAP-style explanation.
// The match score is a weighted sum of four features. For an additive (linear)
// model the exact Shapley value of feature i is  weight_i * (x_i - mean_i),
// where mean_i is the average over the candidate jobs. These are the same
// values the SHAP library would return for this model.

const WEIGHTS = { similarity: 0.45, overlap: 0.3, experience: 0.15, preference: 0.1 };
const NAMES = {
  similarity: "Semantic similarity",
  overlap: "Skill overlap",
  experience: "Experience fit",
  preference: "Preference fit",
};

function matchScore(features) {
  const total = Object.keys(WEIGHTS).reduce((sum, key) => sum + WEIGHTS[key] * features[key], 0);
  return Math.min(1, Math.max(0, total));
}

function meanFeatures(list) {
  const mean = {};
  for (const key of Object.keys(WEIGHTS)) {
    mean[key] = list.length ? list.reduce((s, f) => s + f[key], 0) / list.length : 0;
  }
  return mean;
}

// Returns per-feature contributions in percentage points and a one-line reason.
function explain(features, baseline, matches, profile) {
  const contributions = Object.keys(WEIGHTS)
    .map(key => ({
      feature: NAMES[key],
      impact: Math.round(WEIGHTS[key] * (features[key] - baseline[key]) * 100),
    }))
    .sort((a, b) => Math.abs(b.impact) - Math.abs(a.impact));

  const parts = [];
  if (matches.length) parts.push(`matched on ${matches.slice(0, 4).join(", ")}`);
  if (profile.experienceYears) parts.push(`${profile.experienceYears} ${profile.experienceYears === 1 ? "yr" : "yrs"} experience`);
  const top = contributions[0];
  parts.push(`${top.feature.toLowerCase()} ${top.impact >= 0 ? "raised" : "lowered"} the score most`);
  return { contributions, reason: parts.join("; ") };
}

module.exports = { WEIGHTS, matchScore, meanFeatures, explain };
