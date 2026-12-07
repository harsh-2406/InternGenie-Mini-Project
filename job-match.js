// Each pair contains the name shown in the UI and a pattern for how people write it.
// A pipe separates aliases. For example, "postgres(?:ql)?" matches Postgres and PostgreSQL.
const SKILLS = [
  ["JavaScript", "javascript|js|ecmascript"], ["TypeScript", "typescript|ts"],
  ["Python", "python"], ["Java", "java"], ["C++", "c\\+\\+"], ["C#", "c#"],
  ["Go", "golang|go (?:developer|programming|language)"], ["Rust", "rust"],
  ["HTML", "html5?"], ["CSS", "css3?"], ["React", "react(?:\\.js|js)?"],
  ["Angular", "angular(?:js)?"], ["Vue", "vue(?:\\.js|js)?"], ["Node.js", "node\\.js|nodejs"],
  ["Express", "express\\.js|expressjs|express"], ["Django", "django"], ["Flask", "flask"],
  ["Spring Boot", "spring boot"], ["REST APIs", "rest(?:ful)? apis?|restful services"],
  ["GraphQL", "graphql"], ["SQL", "sql|structured query language"],
  ["PostgreSQL", "postgres(?:ql)?"], ["MySQL", "mysql"], ["MongoDB", "mongodb"],
  ["Redis", "redis"], ["Git", "git"], ["Docker", "docker"], ["Kubernetes", "kubernetes|k8s"],
  ["Linux", "linux"], ["AWS", "aws|amazon web services"], ["Azure", "azure"],
  ["Google Cloud", "google cloud(?: platform)?|gcp"], ["Terraform", "terraform"],
  ["CI/CD", "ci\\s*/\\s*cd|continuous integration|continuous delivery"],
  ["Excel", "(?:microsoft |ms )?excel"], ["Power BI", "power\\s*bi"], ["Tableau", "tableau"],
  ["Statistics", "statistics|statistical analysis"], ["Data Analysis", "data analys(?:is|tics)"],
  ["Machine Learning", "machine learning|ml"], ["Pandas", "pandas"], ["NumPy", "numpy"],
  ["TensorFlow", "tensorflow"], ["PyTorch", "pytorch"], ["Figma", "figma"],
  ["UI/UX", "ui\\s*/\\s*ux|ux\\s*/\\s*ui|ux design|user experience(?: design)?"],
  ["User Research", "user research|usability testing"], ["Communication", "communication(?: skills)?"],
  ["Project Management", "project management"], ["Agile", "agile"], ["Scrum", "scrum"],
  ["SEO", "seo|search engine optimization"], ["Digital Marketing", "digital marketing"],
  ["Copywriting", "copywriting"], ["Market Research", "market research"],
// Compile once at startup. The boundaries keep short names from matching inside
// larger words or dotted technology names, such as "JS" inside "React.js".
].map(([name, aliases]) => ({
  name,
  pattern: new RegExp(`(?<![\\w.#+])(?:${aliases})(?![\\w+#])`, "i"),
}));

// Both features use the same dictionary so abbreviations such as PostgreSQL and Postgres agree.
function findSkills(text) {
  // Treat line breaks and repeated spaces as a single space to detect phrases.
  const normalized = text.replace(/\s+/g, " ");
  return SKILLS.filter(skill => skill.pattern.test(normalized)).map(skill => skill.name);
}

// Compare with the skills mentioned in one user-supplied listing. A detected
// keyword is evidence of a mention, while a missing keyword may be a wording gap.
function matchJob(resumeText, description) {
  const listedSkills = findSkills(description);
  const resumeSkills = new Set(findSkills(resumeText));
  const matched = [];
  const missing = [];

  // Walk the listing's recognized skills so unrelated resume skills stay out of the result.
  for (const skill of listedSkills) {
    (resumeSkills.has(skill) ? matched : missing).push(skill);
  }

  // Use a few representative skills in each tip while returning all detected
  // matches and gaps for the frontend to list separately.
  const recommendations = [];
  if (matched.length) {
    recommendations.push(`Highlight ${matched.slice(0, 3).join(", ")} in a relevant project or experience bullet. Describe what you did and the result.`);
  }
  if (missing.length) {
    recommendations.push(`Review ${missing.slice(0, 3).join(", ")} against the listing. If you have used any of them, add a concrete example. For a required skill you are still learning, consider a small project that demonstrates it.`);
  }
  if (!listedSkills.length) {
    recommendations.push("Paste the qualifications or requirements section for a more specific comparison. Review any specialist terms against your resume manually.");
  }

  return { matched, missing, recommendations };
}

module.exports = { findSkills, matchJob };
