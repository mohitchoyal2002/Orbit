import { Activity, ArrowUpRight, GraduationCap, UsersRound, CreditCard, Inbox, LogOut, MessageCircle, PhoneCall } from "lucide-react";
import OrbitBrand from "./orbit-brand";
import SubscribePrompt from "./subscribe-prompt";

type Props = {
  active: "inbox" | "operations" | "admissions" | "tracking" | "calling" | "subscription" | "whatsapp" | "team";
  websiteHref: string;
  portalHref: string;
  studioHref?: string;
  owner?: boolean;
  clientId?: string;
  tracking?: boolean;
  whatsapp?: boolean;
  calling?: boolean;
  subscribed?: boolean;
  locked?: boolean;
};

export default function WorkspaceNav({ active, websiteHref, portalHref, studioHref = "/studio", owner = false, clientId, tracking = true, whatsapp = false, calling = true, subscribed = false, locked = false }: Props) {
  const target = (path: string) => clientId ? `${path}?client=${encodeURIComponent(clientId)}` : path;
  const subscription = target("/subscription");
  const links = locked ? [] : [
    { id: "operations", title: "Enquiry inbox", href: target(portalHref), Icon: Inbox },
    ...(whatsapp ? [{ id: "whatsapp", title: "WhatsApp", href: target("/whatsapp"), Icon: MessageCircle }] : []),
    ...(tracking ? [{ id: "tracking", title: "AI tracking", href: target("/tracking"), Icon: Activity }] : []),
    ...(calling ? [{ id: "calling", title: "AI calling", href: target("/calling"), Icon: PhoneCall }] : []),
    { id: "admissions", title: "Admissions", href: target("/coaching"), Icon: GraduationCap },
    { id: "team", title: "Team", href: target("/team"), Icon: UsersRound },
    { id: "advanced", title: "Operations", href: target("/portal/advanced"), Icon: Activity },
  ];
  return <header className="workspace-nav" data-workspace-nav>
    <a className="skip-link" href="#workspace-content">Skip to content</a>
    <OrbitBrand href={websiteHref}/>
    <div className="workspace-identity"><strong>Client portal</strong></div>
    {links.length > 0 && <nav className="workspace-tabs" aria-label="Workspace navigation" data-items={links.length}>
      {links.map(({ id, title, href, Icon }) => <a key={id} href={href} aria-current={active === id ? "page" : undefined}><Icon size={18} aria-hidden="true"/><span>{title}</span></a>)}
    </nav>}
    <div className="workspace-links">
      <a href={subscription} className={subscribed ? "workspace-plan" : "workspace-plan workspace-subscribe"} aria-current={active === "subscription" ? "page" : undefined}><CreditCard size={17} aria-hidden="true"/>{subscribed ? "Subscription" : "Subscribe"}</a>
      <a href={owner ? studioHref : websiteHref} className="workspace-website">{owner ? "Admin dashboard" : "Website"} <ArrowUpRight size={16} aria-hidden="true"/></a>
      <a className="workspace-signout" href="/logout" target="_top" aria-label="Sign out"><LogOut size={17} aria-hidden="true"/><span>Sign out</span></a>
    </div>
    {!subscribed && active !== "subscription" && <SubscribePrompt href={subscription}/>}
  </header>;
}
