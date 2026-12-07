// Convert a supported upload into visible text, detected web links, and raw link targets.
const path = require("node:path");
const mammoth = require("mammoth");
// pdf-parse 1.1.1 bundles this PDF.js build, which exposes link annotations.
const { PDFJS } = require("pdf-parse/lib/pdf.js/v1.10.100/build/pdf.js");

// Parse through PDF.js on the server and disable its dynamic code evaluation option.
PDFJS.disableWorker = true;
PDFJS.isEvalSupported = false;

// PDFs keep visible text and clickable annotations in separate structures.
// Read both from each page and collect external link destinations as we go.
async function readPdf(buffer, targets) {
  // Give the bundled PDF reader a zero-offset view of the upload.
  const task = PDFJS.getDocument({ data: Uint8Array.from(buffer) });
  try {
    const document = await task.promise;
    const pages = [];
    for (let number = 1; number <= document.numPages; number++) {
      const page = await document.getPage(number);
      const [content, annotations] = await Promise.all([
        page.getTextContent(),
        page.getAnnotations(),
      ]);

      // Internal page jumps have no external URL and can be ignored here.
      for (const annotation of annotations) {
        if (annotation.subtype === "Link" && annotation.url) {
          targets.add(annotation.url);
        }
      }

      // Text items on the same baseline belong to the same line. Insert a break
      // when the vertical coordinate changes so words from different lines stay separate.
      let previousY;
      const lines = content.items.map(item => {
        const y = item.transform[5];
        const separator = previousY === undefined || previousY === y ? "" : "\n";
        previousY = y;
        return separator + item.str;
      });
      pages.push(lines.join(""));
    }
    return pages.join("\n\n");
  } finally {
    // Release PDF.js resources even if a page fails to parse.
    await task.destroy();
  }
}

// Mammoth opens the Word file and exposes paragraphs, text runs, and hyperlinks
// as nested objects. Walk the objects once to recover both text and destinations.
async function readDocx(buffer, targets) {
  function readElement(element) {
    if (element.type === "hyperlink" && element.href) targets.add(element.href);
    if (element.type === "text") return element.value;
    if (element.type === "tab") return "\t";
    // Preserve the text under each element, including the visible hyperlink label.
    const text = (element.children || []).map(readElement).join("");
    return element.type === "paragraph" ? text + "\n\n" : text;
  }

  let text = "";
  await mammoth.convertToHtml({ buffer }, {
    transformDocument(document) {
      // Read labels and destinations from the same tree without rendering HTML or images.
      text = readElement(document);
      return { ...document, children: [] };
    },
  });
  return text;
}

// Merge URLs written in the resume with the embedded targets from the format reader.
function collectLinks(text, targets) {
  // Recognize explicit HTTP(S) URLs, www addresses, and common profile domains
  // written without a scheme. The left boundary avoids matching inside email addresses.
  const visibleLinks = /(?<![\w@./-])(?:https?:\/\/|www\.|(?:linkedin|github)\.com(?=[/\s).,;:!?\]}]|$))[^\s<>"']*/gi;
  const links = new Set();
  for (const match of text.matchAll(visibleLinks)) {
    // Trim closing punctuation commonly used around links in sentences.
    targets.add(match[0].replace(/[.,;:!?)\]}]+$/, ""));
  }
  for (const target of targets) {
    // Add a scheme for supported shorthand, then let URL parse and normalize it.
    // Only display HTTP(S) destinations. The raw targets still carry mailto: and tel:.
    const candidate = /^(?:www\.|(?:linkedin|github)\.com(?:[/?#]|$))/i.test(target)
      ? "https://" + target
      : target;
    if (!/^https?:\/\//i.test(candidate)) continue;
    try {
      const url = new URL(candidate);
      // Skip URLs with embedded credentials and deduplicate the normalized addresses.
      if (!url.username && !url.password && url.hostname.includes(".")) {
        links.add(url.href);
      }
    } catch {
      // Skip malformed destinations and keep processing the resume.
    }
  }
  return [...links];
}

// Dispatch by extension. Plain text has no embedded annotations or hyperlinks.
const readers = {
  ".pdf": readPdf,
  ".docx": readDocx,
  ".txt": buffer => buffer.toString("utf8"),
};

// Multer supplies originalname and buffer. A new Set keeps targets isolated per upload.
async function readResume(file) {
  const extension = path.extname(file.originalname).toLowerCase();
  if (!Object.hasOwn(readers, extension)) throw new Error("UNSUPPORTED");

  const targets = new Set();
  const text = await readers[extension](file.buffer, targets);
  return { text, links: collectLinks(text, targets), targets };
}

module.exports = { readResume };
