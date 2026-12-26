import { Activity, ArrowUpRight, CreditCard, Inbox, LogOut, MessageCircle, PhoneCall } from "lucide-react";
import type { Currency } from "@/lib/subscription";
import { brandCss, logoPlate, logoUrl, savedTheme, type BrandedWorkspace } from "@/lib/brand";
import OrbitBrand from "./orbit-brand";
import SubscribePrompt from "./subscribe-prompt";

type Props = {
  active: "inbox" | "operations" | "admissions" | "tracking" | "calling" | "subscription" | "whatsapp";
  websiteHref: string;
  portalHref: string;
  studioHref?: string;
  owner?: boolean;
  clientId?: string;
  brand?: BrandedWorkspace & { currency?: Currency };
  tracking: boolean;
  whatsapp: boolean;
  calling: boolean;
  subscribed?: boolean;
  locked?: boolean;
};

export default function WorkspaceNav({ active, websiteHref, portalHref, studioHref = "/studio", owner = false, clientId, brand, tracking, whatsapp, calling, subscribed = false, locked = false }: Props) {
  const target = (path: string) => clientId ? `${path}?client=${encodeURIComponent(clientId)}` : path;
  const subscription = target("/subscription");
  const logo = brand && logoUrl(brand), theme = brand && savedTheme(brand);
  const links = locked ? [] : [
    { id: "operations", title: "Enquiry inbox", href: target(portalHref), Icon: Inbox },
    ...(whatsapp ? [{ id: "whatsapp", title: "WhatsApp", href: target("/whatsapp"), Icon: MessageCircle }] : []),
    ...(tracking ? [{ id: "tracking", title: "AI tracking", href: target("/tracking"), Icon: Activity }] : []),
    ...(calling ? [{ id: "calling", title: "AI calling", href: target("/calling"), Icon: PhoneCall }] : []),
  ];
  return <header className="workspace-nav" data-workspace-nav data-mode={theme?.mode}>
    <a className="skip-link" href="#workspace-content">Skip to content</a>
    {theme && <style>{brandCss(theme)}</style>}
    {logo ? <a className="workspace-brand" href={target(portalHref)} data-plate={logoPlate(brand)}><img src={logo} alt={brand.name}/></a> : <OrbitBrand href={websiteHref}/>}
    <div className="workspace-identity"><strong>{logo ? "Powered by OrbitFlow" : "Client portal"}</strong></div>
    {links.length > 0 && <nav className="workspace-tabs" aria-label="Workspace navigation" data-items={links.length}>
      {links.map(({ id, title, href, Icon }) => <a key={id} href={href} aria-current={active === id ? "page" : undefined}><Icon size={18} aria-hidden="true"/><span>{title}</span></a>)}
    </nav>}
    <div className="workspace-links">
      <a href={subscription} className={subscribed ? "workspace-plan" : "workspace-plan workspace-subscribe"} aria-current={active === "subscription" ? "page" : undefined}><CreditCard size={17} aria-hidden="true"/>{subscribed ? <><span className="workspace-plan-long">Manage subscription</span><span className="workspace-plan-short">Subscription</span></> : "Subscribe"}</a>
      <a href={owner ? studioHref : websiteHref} className="workspace-website">{owner ? "Admin dashboard" : "Website"} <ArrowUpRight size={16} aria-hidden="true"/></a>
      <a className="workspace-signout" href="/logout" target="_top" aria-label="Sign out"><LogOut size={17} aria-hidden="true"/><span>Sign out</span></a>
    </div>
    {!subscribed && !owner && active !== "subscription" && <SubscribePrompt href={subscription} currency={brand?.currency}/>}
  </header>;
}
