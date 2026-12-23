"use client";

import { useRef, useState, type ComponentProps } from "react";
import { Dialog, DialogContent } from "@/components/ui/dialog";

type Props = ComponentProps<typeof DialogContent> & { open: boolean; onOpenChange: (open: boolean) => void };

// These dialogs open from state, not a trigger. Closing clears that state, so the last content is
// kept until the exit ends, and focus goes back to whatever had it before.
export default function WorkspaceDialog({ open, onOpenChange, children, ...props }: Props) {
  const [shown, setShown] = useState(children);
  const trigger = useRef<Element | null>(null);
  if (open && shown !== children) setShown(children);
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent
      onOpenAutoFocus={() => { trigger.current = document.activeElement; }}
      onCloseAutoFocus={event => {
        event.preventDefault();
        if (trigger.current instanceof HTMLElement && trigger.current.isConnected) trigger.current.focus();
      }}
      {...props}>{open ? children : shown}</DialogContent>
  </Dialog>;
}
