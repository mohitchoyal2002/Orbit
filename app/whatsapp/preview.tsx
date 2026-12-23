import { Fragment, type ReactNode } from "react";
import { ExternalLink, Phone, Reply } from "lucide-react";
import { blankName, type TemplateButton } from "@/lib/whatsapp-shared";

const icons = { website: ExternalLink, call: Phone, reply: Reply };

const marks = { "*": "strong", _: "em", "~": "s" } as const;
const parts = /(\{\{\s*(?:[a-z_]+|\d+)\s*\}\}|\*[^*\n]+\*|(?<![\p{L}\p{N}{])_[^_\n]+_(?![\p{L}\p{N}}])|~[^~\n]+~)/u;

// Shows WhatsApp's own marks (*bold*, _italic_ and ~struck out~) and the blanks that still need a value.
export function WhatsAppText({ text }: { text: string }) {
  return <>{text.split(parts).map((part, index) => {
    if (part.startsWith("{{") && part.endsWith("}}")) return <span key={index} className="wa-blank">{blankName(part.slice(2, -2).trim())}</span>;
    const Tag = part.length > 2 && part[0] === part.at(-1) ? marks[part[0] as keyof typeof marks] : undefined;
    return Tag ? <Tag key={index}><WhatsAppText text={part.slice(1, -1)}/></Tag> : <Fragment key={index}>{part}</Fragment>;
  })}</>;
}

export function MessagePreview({ business, header, body, footer, buttons = [], empty }: { business: string; header?: string; body: string; footer?: string; buttons?: TemplateButton[]; empty?: ReactNode }) {
  return <div className="wa-chat">
    <strong className="wa-chat-name">{business}</strong>
    {body.trim() || header ? <div className="wa-card">
      <div className="wa-bubble">
        {header && <strong className="wa-bubble-title">{header}</strong>}
        <p><WhatsAppText text={body}/></p>
        {footer && <small>{footer}</small>}
      </div>
      {buttons.map((button, index) => {
        const Icon = icons[button.type];
        return <span key={index} className="wa-bubble-button"><Icon size={16} aria-hidden="true"/>{button.text || "Button text"}</span>;
      })}
    </div> : <p className="wa-empty">{empty}</p>}
  </div>;
}
