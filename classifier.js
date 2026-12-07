// Report section 5.3.5 - classify each job as Strong, Moderate or Low Match.
// Uses a Random Forest when a trained model exists at data/classifier-model.json
// (create it with `npm run train`). Until then it falls back to fixed thresholds
// on the weighted match score, so the app works before any labeled data exists.
const fs = require("node:fs");
const path = require("node:path");
const { RandomForestClassifier } = require("ml-random-forest");
const { matchScore } = require("./explain");

const LABELS = ["Low", "Moderate", "Strong"];
const MODEL_PATH = path.join(__dirname, "data", "classifier-model.json");
const FEATURE_KEYS = ["similarity", "overlap", "experience", "preference"];

let model = null;
try {
  if (fs.existsSync(MODEL_PATH)) {
    model = RandomForestClassifier.load(JSON.parse(fs.readFileSync(MODEL_PATH, "utf8")));
    console.log("Loaded Random Forest classifier from", MODEL_PATH);
  }
} catch (error) {
  console.warn("Could not load classifier model, using thresholds:", error.message);
}

const toVector = features => FEATURE_KEYS.map(key => features[key]);

// Thresholds are starting values. Tune them after looking at real output.
function thresholdLabel(features) {
  const score = matchScore(features);
  return score >= 0.6 ? "Strong" : score >= 0.4 ? "Moderate" : "Low";
}

function classify(features) {
  if (model) {
    try {
      return LABELS[model.predict([toVector(features)])[0]] || thresholdLabel(features);
    } catch {
      // Fall through to thresholds.
    }
  }
  return thresholdLabel(features);
}

function train(rows) {
  const forest = new RandomForestClassifier({ nEstimators: 50, maxFeatures: 2, seed: 42 });
  forest.train(rows.map(r => toVector(r)), rows.map(r => LABELS.indexOf(r.label)));
  return forest;
}

module.exports = { LABELS, MODEL_PATH, classify, train, toVector };
