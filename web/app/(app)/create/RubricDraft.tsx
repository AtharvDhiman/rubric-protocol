"use client";

import { useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import bs58 from "bs58";
import { draftAuthMessage, MAX_DRAFT_BRIEF } from "@/lib/evidence-draft-intent";
import type { Rubric } from "@/lib/hash";

type Suggestion = Rubric & { model: string };

export function RubricDraft({ onApply, hasEdits }: { onApply: (rubric: Rubric) => void; hasEdits: boolean }) {
  const { publicKey, signMessage } = useWallet();
  const [brief, setBrief] = useState("");
  const [phase, setPhase] = useState<"ready" | "signing" | "drafting">("ready");
  const [suggestion, setSuggestion] = useState<Suggestion | null>(null);
  const [problem, setProblem] = useState("");

  async function generate() {
    if (phase !== "ready" || !publicKey || !signMessage || !brief.trim()) return;
    setSuggestion(null);
    setProblem("");
    const text = brief.trim();
    const address = publicKey.toBase58();
    const issuedAt = new Date().toISOString();
    setPhase("signing");
    let signature: string;
    try {
      signature = bs58.encode(await signMessage(new TextEncoder().encode(draftAuthMessage(address, text, issuedAt))));
    } catch {
      setProblem("Wallet signature declined. The brief was not sent.");
      setPhase("ready");
      return;
    }
    setPhase("drafting");
    try {
      const response = await fetch("/api/v1/rubric-drafts", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ address, brief: text, proof: { signature, issuedAt } }),
        signal: AbortSignal.timeout(30_000),
      });
      const data = await response.json();
      if (response.ok) setSuggestion(data);
      else setProblem(data?.error ?? "The draft service is unavailable.");
    } catch {
      setProblem("The draft service is unavailable. You can keep editing your clauses.");
    } finally {
      setPhase("ready");
    }
  }

  return (
    <details style={{ marginTop: 24 }}>
      <summary>Draft clauses with Gemini</summary>
      <label className="label" htmlFor="draft-brief" style={{ display: "block", marginTop: 12 }}>WORK BRIEF</label>
      <textarea id="draft-brief" className="field field-clause" aria-describedby="draft-privacy" rows={4}
        value={brief} maxLength={MAX_DRAFT_BRIEF} disabled={phase !== "ready"}
        onChange={(event) => { setBrief(event.target.value); setSuggestion(null); setProblem(""); }}
        style={{ marginTop: 8, overflow: "auto" }} />
      <p id="draft-privacy">Send only a brief you can share with Gemini. Confirm the suggested evidence and thresholds before sealing.</p>
      {!signMessage && <p>Connect a wallet that supports message signing to request a draft.</p>}
      <button type="button" className="btn" disabled={!brief.trim() || !signMessage || phase !== "ready"} onClick={generate}>
        Generate draft
      </button>
      {phase !== "ready" && <p role="status">{phase === "signing" ? "Approve the draft request in your wallet." : "Generating draft…"}</p>}
      {problem && <p role="alert">{problem}</p>}
      {suggestion && (
        <div aria-live="polite" style={{ marginTop: 16, overflowWrap: "anywhere" }}>
          <h3>{suggestion.title}</h3>
          <p>Suggested by {suggestion.model}</p>
          <ol>{suggestion.clauses.map((clause, index) => <li key={index}>{clause}</li>)}</ol>
          <button type="button" className="btn" onClick={() => { onApply(suggestion); setSuggestion(null); }}>
            {hasEdits ? "Replace current title and clauses" : "Use draft"}
          </button>
        </div>
      )}
    </details>
  );
}
