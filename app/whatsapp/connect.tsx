"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CreditCard, LoaderCircle, Smartphone, UserRound } from "lucide-react";
import type { WorkspaceWhatsApp } from "@/lib/whatsapp";
import { MessagePreview } from "./preview";
import type { Act } from "./workspace";

type LoginResponse = { authResponse?: { code?: string } | null };
type FacebookSdk = { init: (options: object) => void; login: (callback: (response: LoginResponse) => void, options: object) => void };
declare global { interface Window { FB?: FacebookSdk; fbAsyncInit?: () => void } }
type Signup = { type?: string; event?: string; data?: { waba_id?: string; phone_number_id?: string; error_message?: string } };

const steps = [
  { title: "Sign in with Facebook", text: "Use the account that manages your business." },
  { title: "Choose your number", text: "Add a new number, or pick the one on your WhatsApp Business app." },
  { title: "Start messaging", text: "Your chats, templates and campaigns open here." },
];
const needs = [
  { Icon: UserRound, title: "A Facebook account", text: "It needs permission to manage your business." },
  { Icon: Smartphone, title: "A phone number", text: "You can keep using the WhatsApp Business app on the same number. A number on normal WhatsApp has to be removed from it first." },
  { Icon: CreditCard, title: "A payment method with Meta", text: "Meta charges you directly for the messages you send. It isn’t part of your OrbitFlow plan." },
];

// Meta's sign-in answers twice: the window message holds the account IDs and the login callback holds the
// one-time code. Connecting needs both, in either order.
export function useFacebookSignup(setup: WorkspaceWhatsApp["setup"], act: Act, onConnected: () => Promise<void>) {
  const [ready, setReady] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const parts = useRef<{ code?: string; wabaId?: string; phoneId?: string }>({}), waiting = useRef(0);

  const finish = useCallback(async () => {
    const { code, wabaId, phoneId } = parts.current;
    if (!code || !wabaId) return;
    window.clearTimeout(waiting.current);
    parts.current = {};
    const result = await act({ action: "connect", code, wabaId, ...(phoneId ? { phoneId } : {}) }, "WhatsApp connected.");
    setError(result.error ?? "");
    await onConnected();
    setBusy(false);
  }, [act, onConnected]);

  useEffect(() => {
    if (!setup.ready) return;
    const start = () => {
      window.FB?.init({ appId: setup.appId, version: setup.version, autoLogAppEvents: false, xfbml: false, cookie: false });
      setReady(true);
    };
    const failed = () => setError("Facebook’s sign-in couldn’t load. Turn off your ad blocker for this page and reload.");
    let first = 0;
    if (window.FB) first = window.setTimeout(start, 0);
    else {
      // The SDK calls this once it can open the sign-in window.
      window.fbAsyncInit = start;
      document.querySelector("script[data-facebook-sdk]")?.remove();
      const script = document.createElement("script");
      script.src = "https://connect.facebook.net/en_US/sdk.js";
      script.async = true;
      script.crossOrigin = "anonymous";
      script.dataset.facebookSdk = "";
      script.onerror = failed;
      document.head.appendChild(script);
    }
    const listen = (event: MessageEvent) => {
      if (!/^https:\/\/([a-z0-9-]+\.)*facebook\.com$/.test(event.origin) || typeof event.data !== "string") return;
      let message: Signup;
      try { message = JSON.parse(event.data); } catch { return; }
      if (message.type !== "WA_EMBEDDED_SIGNUP") return;
      if (message.event?.startsWith("FINISH") && message.data?.waba_id) {
        parts.current = { ...parts.current, wabaId: message.data.waba_id, phoneId: message.data.phone_number_id };
        void finish();
      } else if (message.event === "ERROR") setError(message.data?.error_message || "Facebook reported a problem. Try again.");
    };
    window.addEventListener("message", listen);
    return () => {
      window.clearTimeout(first);
      window.clearTimeout(waiting.current);
      window.removeEventListener("message", listen);
    };
  }, [setup.ready, setup.appId, setup.version, finish]);

  const connect = () => {
    if (!window.FB) return;
    parts.current = {};
    setError("");
    setBusy(true);
    window.FB.login(response => {
      const code = response.authResponse?.code;
      if (!code) {
        setBusy(false);
        setError(current => current || "The sign-in closed before it finished. Open it again and press Finish on the last screen.");
        return;
      }
      parts.current = { ...parts.current, code };
      waiting.current = window.setTimeout(() => {
        parts.current = {};
        setBusy(false);
        setError("Facebook didn’t share a number. Open the sign-in again and choose one.");
      }, 8000);
      void finish();
    }, {
      config_id: setup.configId, response_type: "code", override_default_response_type: true,
      // Lets people keep the WhatsApp Business app on the number they connect.
      extras: { setup: {}, featureType: "whatsapp_business_app_onboarding", sessionInfoVersion: "3" },
    });
  };
  return { ready, busy, error, connect };
}

export default function Connect({ setup, owner, returning, act, onConnected }: { setup: WorkspaceWhatsApp["setup"]; owner: boolean; returning: boolean; act: Act; onConnected: () => Promise<void> }) {
  const { ready, busy, error, connect } = useFacebookSignup(setup, act, onConnected);
  return <div className="wa-connect">
    <section className="ws-panel wa-connect-main" aria-labelledby="wa-connect">
      <h2 id="wa-connect">{returning ? "Connect your number again" : "Connect your WhatsApp number"}</h2>
      <p className="wa-lead">Reply to customers, get templates approved and send offers, all from this page.</p>
      <ol className="wa-steps">{steps.map(step => <li key={step.title}><div><h3>{step.title}</h3><p>{step.text}</p></div></li>)}</ol>
      <button type="button" className="button button-primary" disabled={!setup.ready || !ready || busy} onClick={connect}>{busy && <LoaderCircle className="spin" size={18} aria-hidden="true"/>}{busy ? "Connecting…" : "Continue with Facebook"}</button>
      <p className="wa-note" role="alert">{error}</p>
      {!setup.ready && <p className="wa-help">{owner ? <>Clients can’t connect yet. Add these settings on the server first: <span className="wa-codes">{setup.missing.map(name => <code key={name}>{name}</code>)}</span></> : "Connecting isn’t open yet. OrbitFlow is finishing its setup with Meta."}</p>}
    </section>
    <div className="wa-connect-side">
      <section className="ws-panel wa-needs" aria-labelledby="wa-needs"><h2 id="wa-needs">What you need</h2>
        <ul>{needs.map(({ Icon, title, text }) => <li key={title}><Icon size={20} aria-hidden="true"/><div><h3>{title}</h3><p>{text}</p></div></li>)}</ul>
      </section>
      <section className="ws-panel wa-sample" aria-label="Example message"><MessagePreview business="Example message" body="Hi Olivia Smith, get 20% off every plan until Sunday. Reply here to book your slot." footer="Reply STOP to opt out" buttons={[{ type: "website", text: "See offers", value: "" }]}/></section>
    </div>
  </div>;
}
