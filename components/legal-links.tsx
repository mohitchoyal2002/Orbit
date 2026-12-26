const pages = [["Back to OrbitFlow", "/"], ["Privacy", "/privacy"], ["Terms", "/terms"], ["Refunds", "/refunds"]];

export default function LegalLinks({ current }: { current: string }) {
  return <nav className="legal-links" aria-label="Policies">
    {pages.filter(([, href]) => href !== current).map(([label, href]) => <a key={href} href={href}>{label}</a>)}
  </nav>;
}
