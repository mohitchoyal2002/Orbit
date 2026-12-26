"use client";

import { useEffect, type CSSProperties } from "react";
import { toast } from "sonner";
import { Toaster } from "@/components/ui/sonner";

const colors = {
  light: { "--normal-bg": "#fff", "--normal-text": "#19283b", "--normal-border": "#cbd7e3", "--border-radius": "12px", fontFamily: "inherit" },
  dark: { "--normal-bg": "var(--ws-raised)", "--normal-text": "var(--ws-ink)", "--normal-border": "var(--ws-edge)", "--border-radius": "12px", fontFamily: "inherit" },
} as Record<"light" | "dark", CSSProperties>;

// Confirmations float above the page, so saving never moves the control being used.
export default function NoticeToast({ notice, onShown, theme }: { notice: string; onShown: () => void; theme: "light" | "dark" }) {
  useEffect(() => {
    if (!notice) return;
    toast.success(notice, { id: "notice" });
    onShown();
  }, [notice, onShown]);
  return <Toaster theme={theme} position="top-center" style={colors[theme]}/>;
}
