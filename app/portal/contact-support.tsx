"use client";

import { useRef, useState, type FormEvent } from "react";
import { Mail } from "lucide-react";

export default function ContactSupport() {
  const [status, setStatus] = useState<"ready" | "sending" | "sent">("ready");
  const [error, setError] = useState("");
  const submission = useRef<{ id: string; message: string } | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (status !== "ready") return;
    const message = String(new FormData(event.currentTarget).get("message") || "").trim();
    if (submission.current?.message !== message) submission.current = { id: crypto.randomUUID(), message };
    setStatus("sending");
    setError("");
    try {
      const response = await fetch("/api/support", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(submission.current),
        signal: AbortSignal.timeout(15000),
      });
      const data = await response.json() as { error?: string };
      if (!response.ok) throw new Error(data.error || "We couldn’t submit your request. Try again.");
      setStatus("sent");
    } catch (err) {
      setError(err instanceof Error ? err.message : "We couldn’t submit your request. Try again.");
      setStatus("ready");
    }
  }

  if (status === "sent") return <p className="workspace-support-confirmation" role="status">Your support request was received. Our team can reply to your sign-in email.</p>;

  return <form className="workspace-support-form" onSubmit={submit}>
    <label htmlFor="workspace-support-message">Anything you’d like us to know? <span>(optional)</span></label>
    <textarea id="workspace-support-message" name="message" rows={3} maxLength={2000} disabled={status === "sending"} />
    <p>We’ll include your sign-in email so the team can reply.</p>
    {error && <p className="workspace-support-error" role="alert">{error}</p>}
    <button type="submit" className="button button-primary" disabled={status === "sending"}>
      <Mail size={17} aria-hidden="true"/>{status === "sending" ? "Sending…" : "Contact our team"}
    </button>
  </form>;
}
