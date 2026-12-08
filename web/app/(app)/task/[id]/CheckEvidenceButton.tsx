"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export function CheckEvidenceButton({ taskId }: { taskId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  async function check() {
    setBusy(true);
    setProblem("");
    try {
      const response = await fetch("/api/tasks/" + encodeURIComponent(taskId) + "/verify", { method: "POST" });
      if (!response.ok) {
        const body = await response.json();
        setProblem(body.error ?? "Evidence checks are temporarily unavailable.");
      }
      router.refresh();
    } catch {
      setProblem("Could not connect. Refresh the task before trying again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <button type="button" className="btn btn-text" disabled={busy} onClick={() => void check()}>
        {busy ? "Checking evidence…" : "Check submitted evidence"}
      </button>
      {problem && <p role="alert">{problem}</p>}
    </>
  );
}
