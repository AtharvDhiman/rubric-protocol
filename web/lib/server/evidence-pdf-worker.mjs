import { parentPort, workerData } from "node:worker_threads";
import { getDocument, VerbosityLevel } from "pdfjs-dist/legacy/build/pdf.mjs";

const normalize = (text) => text.normalize("NFC").replace(/\s+/g, " ").trim();

async function searchPages({ bytes, phrase }) {
  if (!new TextDecoder().decode(bytes.subarray(0, 5)).startsWith("%PDF-")) {
    return { kind: "manual", reason: "The file does not have a supported PDF header." };
  }
  const loading = getDocument({
    data: bytes,
    disableFontFace: true,
    useSystemFonts: false,
    useWasm: false,
    isEvalSupported: false,
    stopAtErrors: true,
    verbosity: VerbosityLevel.ERRORS,
  });
  try {
    const pdf = await loading.promise;
    if (pdf.numPages > 20) return { kind: "manual", reason: "The PDF exceeds the 20-page extraction limit." };
    let emptyPages = 0;
    let firstText;
    for (let page = 1; page <= pdf.numPages; page++) {
      const content = await (await pdf.getPage(page)).getTextContent();
      const text = normalize(content.items.map((item) => item.str ?? "").join(" "));
      if (!text) emptyPages++;
      else firstText ??= { page, excerpt: text.slice(0, 180) };
      const match = text.indexOf(phrase);
      if (match >= 0) {
        return {
          kind: "found", page,
          excerpt: text.slice(Math.max(0, match - 30), match + phrase.length + 30),
        };
      }
    }
    if (emptyPages) {
      return {
        kind: "manual",
        reason: emptyPages === pdf.numPages ? "No page has extractable text. The PDF may be scanned or blank."
          : `${emptyPages} of ${pdf.numPages} pages have no extractable text. The phrase may require visual review.`,
        ...firstText,
      };
    }
    return { kind: "absent", pages: pdf.numPages, ...firstText };
  } catch (error) {
    const unsupported = ["InvalidPDFException", "MissingPDFException", "FormatError"].includes(error?.name);
    return {
      kind: "manual",
      reason: error?.name === "PasswordException" ? "The PDF is password-protected."
        : unsupported ? "The PDF is damaged or uses an unsupported format."
        : "PDF text extraction is currently unavailable.",
    };
  } finally {
    await loading.destroy();
  }
}

parentPort.postMessage(await searchPages(workerData));
