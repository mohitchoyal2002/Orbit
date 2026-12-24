export type Checkout = { keyId: string; subscriptionId: string; email: string; test: boolean };
export type PaymentProof = { razorpay_payment_id: string; razorpay_subscription_id: string; razorpay_signature: string };
type RazorpayWindow = Window & { Razorpay?: new (options: object) => { open: () => void } };

const SCRIPT = "https://checkout.razorpay.com/v1/checkout.js";
let loading: Promise<void> | null = null;

// Razorpay requires its script to come from its own address. It loads only when someone starts to pay.
function loadScript() {
  if ((window as RazorpayWindow).Razorpay) return Promise.resolve();
  loading ??= new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = SCRIPT;
    script.onload = () => resolve();
    script.onerror = () => { script.remove(); loading = null; reject(new Error("The payment window didn’t open. Check your connection and try again.")); };
    document.head.appendChild(script);
  });
  return loading;
}

// Resolves with the signed payment, or with null when the window is closed first.
export async function payByUpi({ keyId, subscriptionId, email }: Checkout, planName: string) {
  await loadScript();
  const { Razorpay } = window as RazorpayWindow;
  if (!Razorpay) throw new Error("The payment window didn’t open. Refresh the page and try again.");
  return new Promise<PaymentProof | null>(resolve => {
    new Razorpay({
      key: keyId, subscription_id: subscriptionId, name: "OrbitFlow", description: `${planName}, every month`,
      prefill: { email }, theme: { color: "#ff8a5f" },
      config: { display: { blocks: { upi: { name: "Pay with UPI", instruments: [{ method: "upi" }] } }, sequence: ["block.upi"], preferences: { show_default_blocks: false } } },
      handler: (proof: PaymentProof) => resolve(proof),
      modal: { ondismiss: () => resolve(null) },
    }).open();
  });
}
