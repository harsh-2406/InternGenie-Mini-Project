// Report sections 5.3.3 and 5.3.4 - Sentence-BERT embeddings and cosine similarity.
// Uses the Sentence-Transformers model all-MiniLM-L6-v2 through Transformers.js.
// The model is downloaded once (about 25 MB) and then runs locally on the server,
// so resume text never leaves it.

let extractorPromise;

function getExtractor() {
  if (!extractorPromise) {
    extractorPromise = import("@xenova/transformers")
      .then(({ pipeline }) => pipeline("feature-extraction", "Xenova/all-MiniLM-L6-v2"))
      .catch(error => {
        extractorPromise = undefined; // allow a retry on the next request
        throw error;
      });
  }
  return extractorPromise;
}

// Returns a normalized 384-dimension vector as a plain array.
async function embed(text) {
  const extractor = await getExtractor();
  const output = await extractor(String(text).slice(0, 2000), { pooling: "mean", normalize: true });
  return Array.from(output.data);
}

// Vectors are normalized, so the dot product equals cosine similarity.
// The full formula is kept so the function is correct for any vectors.
function cosine(a, b) {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

// MiniLM resume-vs-job similarities usually fall between about 0.15 and 0.70.
// Stretch that range to 0..1 so it can be combined with the other features.
function normalizeSimilarity(value) {
  return Math.min(1, Math.max(0, (value - 0.15) / 0.55));
}

module.exports = { embed, cosine, normalizeSimilarity };
