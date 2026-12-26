import type { Metadata } from "next";
import LegalLinks from "@/components/legal-links";
import OrbitBrand from "@/components/orbit-brand";
import { AUTOPAY_RETRIES } from "@/lib/subscription";

export const metadata: Metadata = { title: "Terms of Service — OrbitFlow", description: "The terms for using OrbitFlow: subscriptions, payments, your data and your responsibilities.", alternates: { canonical: "https://www.orbitflow.work/terms" } };

export default function Terms() {
  return <main className="legal-page shell">
    <OrbitBrand/>
    <span className="eyebrow orange">TERMS OF SERVICE</span>
    <h1>What we both<br/>agree to.</h1>
    <p>These terms apply when your business uses OrbitFlow. Last updated: 26 December 2026.</p>
    <nav className="privacy-toc" aria-label="Terms sections"><a href="#payment">Payment</a><a href="#cancelling">Cancelling</a><a href="#responsibilities">Your responsibilities</a><a href="#data">Your data</a><a href="#contact">Contact</a></nav>

    <h2>Who can use OrbitFlow</h2>
    <p>OrbitFlow is for businesses, not for private use. By using it, you confirm that you are allowed to agree to these terms for your business.</p>
    <p>Everyone signs in with a Google account that has been invited to your workspace. You decide who is invited, and you are responsible for what they do there.</p>

    <h2>What you get</h2>
    <p>A subscription opens a private workspace with the features listed for your plan. Features marked “Coming soon” are not part of a plan until they are available.</p>
    <p>OrbitFlow is online software, so nothing is shipped. Your workspace opens in the browser as soon as the first payment is confirmed. Custom work has its own written scope and price.</p>

    <h2 id="payment">Payment</h2>
    <p>You pay each month in advance. Razorpay collects the payment, and it renews automatically every month until you cancel. The price and currency are shown before you pay. Your currency depends on your country and stays the same after the first payment.</p>
    <p>Taxes may be added where the law requires them. Meta charges you directly for WhatsApp messages.</p>
    <p>If a payment fails, it is tried again once a day, up to {AUTOPAY_RETRIES} times. After that the subscription is cancelled and the workspace may close. If a price changes, we tell you before it applies to you, so you can cancel first.</p>

    <h2 id="cancelling">Cancelling and refunds</h2>
    <p>You can cancel at any time from “Manage subscription”. The workspace stays open until the end of the month you paid for. Payments are not refunded. The <a href="/refunds">refund policy</a> explains the details and the exceptions.</p>

    <h2 id="responsibilities">Your responsibilities</h2>
    <p>You decide whom you contact and what you send. Before you message, call or track someone, you need the permission that the law requires where that person lives. You must also follow WhatsApp’s rules for businesses, and stop when someone opts out.</p>
    <p>Do not use OrbitFlow for spam, fraud or anything illegal. Do not try to open another business’s workspace, disturb the service or get around its limits.</p>

    <h2 id="data">Your data</h2>
    <p>Your leads, chats and settings belong to your business. We use them only to run the service, as the <a href="/privacy">privacy policy</a> describes. They stay saved after you cancel, so you can come back. Write to us if you want a copy or want them deleted.</p>

    <h2>Availability</h2>
    <p>OrbitFlow depends on other services, such as Cloudflare, Google, Meta and Razorpay. We work to keep it running, but we cannot promise that it is always available or free of errors. We also do not promise a certain number of leads, replies or sales.</p>

    <h2>If something goes wrong</h2>
    <p>As far as the law allows, OrbitFlow is not responsible for lost profit, lost business or other indirect losses. Our total responsibility for a claim is limited to what you paid us in the 12 months before it. Nothing here limits a responsibility that the law does not let us limit.</p>
    <p>We may pause or close a workspace that breaks these terms. When we can, we tell you first and give you time to fix the problem.</p>

    <h2>Changes and law</h2>
    <p>We may update these terms and will change the date above when we do. If a change matters to you as a subscriber, we tell you by email before it applies. The laws of India apply to these terms. Rights that you cannot give up under the law of your own country still apply.</p>

    <h2 id="contact">Contact</h2>
    <p>Write to <a href="mailto:mohit.choyal@orbitflow.work">mohit.choyal@orbitflow.work</a> with any question about these terms.</p>
    <LegalLinks current="/terms"/>
  </main>;
}
