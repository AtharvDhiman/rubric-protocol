"use client";

import { decodeArtifact, type Artifact } from "@/lib/evidence";

export function EvidenceFiles({ files }: { files: Artifact[] }) {
  function download(file: Artifact) {
    const bytes = Uint8Array.from(decodeArtifact(file));
    const url = URL.createObjectURL(new Blob([bytes], { type: "application/octet-stream" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = file.name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1_000);
  }
  return (
    <ul aria-label="Submitted files">
      {files.map((file) => (
        <li key={file.name}>
          <button type="button" className="btn btn-text" onClick={() => download(file)}>
            Download {file.name}
          </button>
        </li>
      ))}
    </ul>
  );
}
