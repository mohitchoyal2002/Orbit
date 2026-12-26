import type { Metadata } from "next";
import LegalLinks from "@/components/legal-links";
import OrbitBrand from "@/components/orbit-brand";

export const metadata: Metadata = { title: "Refund and Cancellation Policy — OrbitFlow", description: "Cancel OrbitFlow at any time. How cancelling works and when money is returned.", alternates: { canonical: "https://www.orbitflow.work/refunds" } };

export default function Refunds() {
  return <main className="legal-page shell">
    <OrbitBrand/>
    <span className="eyebrow orange">REFUNDS AND CANCELLATION</span>
    <h1>Cancel any time.</h1>
    <p>How to stop your subscription, and what happens to money you already paid. Last updated: 26 December 2026.</p>

    <h2>How to cancel</h2>
    <p>Open your workspace, go to “Manage subscription” and choose “Cancel subscription”. You can also write to <a href="mailto:mohit.choyal@orbitflow.work">mohit.choyal@orbitflow.work</a> from the email address you sign in with.</p>

    <h2>What happens next</h2>
    <p>Nothing more is charged. Your workspace stays open until the end of the month you paid for. Your leads and settings stay saved, and you can subscribe again later.</p>

    <h2>Refunds</h2>
    <p>Payments are not refunded, and that includes a month you used only in part. If you are not sure that OrbitFlow fits your business, ask for a demo before you subscribe.</p>

    <h2>When we do return money</h2>
    <p>If you were charged twice, or charged after you cancelled, write to us with the invoice. We return that payment to the card or UPI account it came from. If the law in your country gives you a right to a refund, you keep that right.</p>

    <h2>Custom work</h2>
    <p>Custom setups are agreed in writing before the work starts. That agreement says how payment and cancelling work for the project.</p>

    <h2>Delivery</h2>
    <p>OrbitFlow is online software. Nothing is shipped, and your workspace opens in the browser as soon as the first payment is confirmed.</p>
    <LegalLinks current="/refunds"/>
  </main>;
}
