// Report sections 5.3.5 and 8.7 - train and evaluate the Random Forest classifier.
//
// Step 1: use the app with several different resumes (10+ is a good start).
// Step 2: npm run export-labels   -> writes data/to-label.json
// Step 3: open it, copy it to data/labeled.json, and fill in "label" for each row
//         with "Strong", "Moderate" or "Low" based on YOUR OWN judgment of how well
//         the job fits that resume. Do not copy the "predicted" column, or the
//         model will only learn the threshold rule.
// Step 4: npm run train           -> prints precision/recall and saves the model.
const fs = require("node:fs");
const path = require("node:path");
const { LABELS, MODEL_PATH, train } = require("./classifier");

const dataDir = path.join(__dirname, "data");

if (process.argv.includes("--export")) {
  const db = require("./db");
  const rows = db.exportTrainingRows().map(r => ({ ...r, label: "" }));
  fs.writeFileSync(path.join(dataDir, "to-label.json"), JSON.stringify(rows, null, 2));
  console.log(`Wrote ${rows.length} rows to data/to-label.json`);
  process.exit(0);
}

const file = path.join(dataDir, "labeled.json");
if (!fs.existsSync(file)) {
  console.error("Missing data/labeled.json. See the steps at the top of this file.");
  process.exit(1);
}
const rows = JSON.parse(fs.readFileSync(file, "utf8")).filter(r => LABELS.includes(r.label));
if (rows.length < 40 || new Set(rows.map(r => r.label)).size < 3) {
  console.error(`Need at least 40 labeled rows covering all three classes (found ${rows.length}).`);
  process.exit(1);
}

// Seeded shuffle, then an 80/20 train/test split.
let seed = 42;
const random = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
const shuffled = [...rows].sort(() => random() - 0.5);
const cut = Math.floor(shuffled.length * 0.8);
const trainRows = shuffled.slice(0, cut);
const testRows = shuffled.slice(cut);

const forest = train(trainRows);
const predicted = forest.predict(testRows.map(r => [r.similarity, r.overlap, r.experience, r.preference]));
const actual = testRows.map(r => LABELS.indexOf(r.label));

const accuracy = predicted.filter((p, i) => p === actual[i]).length / actual.length;
console.log(`Test rows: ${testRows.length}   Accuracy: ${(accuracy * 100).toFixed(1)}%`);
LABELS.forEach((name, c) => {
  const tp = predicted.filter((p, i) => p === c && actual[i] === c).length;
  const predictedCount = predicted.filter(p => p === c).length;
  const actualCount = actual.filter(a => a === c).length;
  const precision = predictedCount ? tp / predictedCount : 0;
  const recall = actualCount ? tp / actualCount : 0;
  console.log(`${name.padEnd(9)} precision ${precision.toFixed(2)}  recall ${recall.toFixed(2)}  (n=${actualCount})`);
});

// Save a final model trained on all labeled rows.
fs.writeFileSync(MODEL_PATH, JSON.stringify(train(rows).toJSON()));
console.log("Saved", MODEL_PATH, "- restart the server to use it.");
