"use client";

import { useEffect, useRef, useState, type ChangeEvent, type CSSProperties } from "react";
import { ImagePlus, Inbox, LoaderCircle, RotateCw, X } from "lucide-react";
import {
  brandTheme, LOGO_LIMIT, logoBox, logoPalette, logoPlate, logoSetting, logoUrl, paletteColours, savedTheme, whitenSheet,
  type BrandedWorkspace, type BrandLogo, type BrandTheme, type LogoSetting, type MeasuredColour,
} from "@/lib/brand";

const unreadable = "This image could not be opened. Choose a PNG, JPG, WebP or SVG logo.";

function draw(width: number, height: number, source: CanvasImageSource, box?: { x: number; y: number; width: number; height: number }) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  const context = canvas.getContext("2d")!;
  context.imageSmoothingQuality = "high";
  if (box) context.drawImage(source, box.x, box.y, box.width, box.height, 0, 0, canvas.width, canvas.height);
  else context.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}

type ReadLogo = { logo: BrandLogo; palette: MeasuredColour[]; behind: LogoSetting["behind"] };

/** Cuts the empty margin off, reads the colours, and saves a small copy. An SVG becomes a plain picture. */
async function readLogo(file: File): Promise<ReadLogo> {
  if (file.size > 10_000_000) throw new Error("Choose a logo smaller than 10 MB.");
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode().catch(() => { throw new Error(unreadable); });
    const longest = Math.max(image.naturalWidth, image.naturalHeight);
    if (!longest) throw new Error(unreadable);
    const scale = file.type === "image/svg+xml" ? 960 / longest : Math.min(1, 960 / longest);
    const full = draw(image.naturalWidth * scale, image.naturalHeight * scale, image);
    const pixels = full.getContext("2d")!.getImageData(0, 0, full.width, full.height), box = logoBox(pixels);
    if (!box) throw new Error("This image looks empty. Choose another logo.");
    // Cutting the margin off changes the corners, so the colours come from the uncut picture.
    const palette = logoPalette(pixels), { behind, ...setting } = logoSetting(pixels), look = { ...paletteColours(palette), ...setting };
    whitenSheet(pixels);
    full.getContext("2d")!.putImageData(pixels, 0, 0);
    for (const limit of [1, .7, .45]) {
      const fit = Math.min(1, 480 * limit / box.width, 192 * limit / box.height);
      const small = draw(box.width * fit, box.height * fit, full, box);
      for (const saved of [small.toDataURL("image/png"), small.toDataURL("image/webp", .9)]) {
        if (saved.length <= LOGO_LIMIT) return { logo: { image: saved, ...look }, palette, behind };
      }
    }
    throw new Error("This logo is too detailed. Choose a simpler or smaller one.");
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Asks Gemini for the theme. Null keeps the one read from the logo. */
async function themeFor({ logo: { image, backdrop }, palette, behind }: ReadLogo): Promise<BrandTheme | null> {
  try {
    const response = await fetch("/api/admin/theme", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ image, palette, behind, backdrop }) });
    return response.ok ? (await response.json() as { theme: BrandTheme | null }).theme : null;
  } catch { return null; }
}

type Props = {
  workspace?: BrandedWorkspace;
  value: BrandLogo | null | undefined;
  onChange: (logo: BrandLogo | null | undefined) => void;
  /** True while Gemini chooses the theme, so an unfinished one is not saved. */
  choosing: boolean;
  onChoosing: (choosing: boolean) => void;
};

/** `undefined` keeps what the workspace has, and `null` removes it. */
export default function LogoField({ workspace, value, onChange, choosing, onChoosing }: Props) {
  const [error, setError] = useState("");
  const [chosenBy, setChosenBy] = useState<"gemini" | "logo">();
  const turn = useRef(0);
  const chosen = useRef<ReadLogo>(undefined);
  const input = useRef<HTMLInputElement>(null);
  const saved = workspace && logoUrl(workspace);
  const theme = workspace && savedTheme(workspace);
  const shown = value ?? (value === undefined && saved && theme ? { ...theme, image: saved, backdrop: workspace.backdrop } : null);

  // An answer that arrives after the form is closed is dropped.
  useEffect(() => () => { turn.current++; }, []);

  async function choose(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    const mine = ++turn.current;
    setError("");
    onChoosing(true);
    try {
      const read = await readLogo(file);
      if (mine !== turn.current) return;
      chosen.current = read;
      onChange(read.logo);
      await askGemini();
    } catch (e) {
      if (mine !== turn.current) return;
      setError(e instanceof Error && !(e instanceof DOMException) ? e.message : unreadable);
      onChoosing(false);
    }
  }

  async function askGemini() {
    if (!chosen.current) return;
    const mine = ++turn.current, { logo } = chosen.current;
    setChosenBy(undefined);
    onChoosing(true);
    const theme = await themeFor(chosen.current);
    if (mine !== turn.current) return;
    if (theme) onChange({ ...logo, ...theme });
    setChosenBy(theme ? "gemini" : "logo");
    onChoosing(false);
  }

  function remove() {
    turn.current++;
    onChoosing(false);
    setError("");
    onChange(saved ? null : undefined);
    input.current?.focus();
  }

  return <div className="admin-logo" role="group" aria-labelledby="logo-label">
    <span id="logo-label">Brand logo <small>(optional)</small></span>
    {shown && <div className="admin-logo-preview" data-mode={shown.mode} style={brandTheme(shown) as CSSProperties}>
      <div className="admin-logo-image" data-plate={logoPlate(shown)}><img src={shown.image} alt="Chosen logo"/></div>
      <div className="admin-logo-sample" aria-hidden="true"><span><Inbox size={16}/>Enquiry inbox</span><p><b>Add lead</b><i>Subscribe</i></p></div>
    </div>}
    <div className="admin-logo-actions">
      <label className="admin-secondary"><input ref={input} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" aria-describedby="logo-help" onChange={event => void choose(event)}/><ImagePlus size={17} aria-hidden="true"/>{shown ? "Change logo" : "Choose logo"}</label>
      {value && chosenBy === "logo" && !choosing && <button type="button" className="admin-secondary" onClick={() => void askGemini()}><RotateCw size={17} aria-hidden="true"/>Ask Gemini again</button>}
      {shown && <button type="button" className="admin-secondary" onClick={remove}><X size={17} aria-hidden="true"/>Remove</button>}
    </div>
    {error ? <p className="admin-error" role="alert" id="logo-help">{error}</p>
      : <p className="admin-hint" role="status" id="logo-help">{choosing ? <><LoaderCircle className="animate-spin" size={15} aria-hidden="true"/>Gemini is choosing the theme…</>
        : !shown ? "Gemini chooses the theme of the client’s workspace from this logo. Without a logo, it keeps the OrbitFlow look."
        : chosenBy === "gemini" ? `Gemini chose this ${shown.mode} theme. It is saved with the workspace.`
        : chosenBy === "logo" ? "Gemini didn’t answer, so these colours come straight from the logo."
        : "This is the logo and theme of the client’s workspace."}</p>}
  </div>;
}
