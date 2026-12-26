/** A client's logo and the dashboard colours made from it. Used by the browser, the server and the tests. */
export type BrandColours = {
  /** Buttons and icons. */
  accent: string;
  /** Tints the pages. */
  base: string;
  /** Small secondary details. */
  highlight: string;
};
export type BrandTheme = BrandColours & { mode: "dark" | "light" };
/** The backdrop is what the artwork needs behind it to be seen. */
export type BrandLogo = BrandTheme & { image: string; backdrop: "none" | "light" | "dark" };
/** A colour of the artwork and the percentage of it that it covers. */
export type MeasuredColour = { hex: string; share: number };
/** The brand columns of a workspace. They are null until the workspace has a logo. */
export type BrandedWorkspace = {
  id: string; name: string; accent: string | null; base: string | null; highlight: string | null;
  mode: BrandTheme["mode"] | null; backdrop: BrandLogo["backdrop"] | null; logo_at: number | null;
};

export const LOGO_LIMIT = 200_000;
export const logoUrl = (workspace: BrandedWorkspace) => workspace.logo_at ? `/api/workspace-logo?client=${workspace.id}&v=${workspace.logo_at}` : null;
export const savedTheme = ({ accent, base, highlight, mode }: BrandedWorkspace): BrandTheme | null => accent && base && highlight && mode ? { accent, base, highlight, mode } : null;

/** The plate behind the logo, when the menu itself is not the surface the artwork needs. */
export const logoPlate = ({ mode, backdrop }: Pick<BrandedWorkspace, "mode" | "backdrop">) => backdrop && backdrop !== "none" && backdrop !== mode ? backdrop : undefined;

// The default colours in app/workspace.css. A brand keeps their lightness and changes only their hue.
export const surfaces = {
  "--ws-bg": "#111925", "--ws-surface": "#182231", "--ws-raised": "#223044", "--ws-line": "#2d3b50",
  "--ws-ink": "#eef3f9", "--ws-muted": "#a9b7ca", "--ws-soft": "#c6d1df",
  "--ws-nav": "#0d141e", "--ws-head": "#141d2a", "--ws-hover": "#1d293a", "--ws-edge": "#42536b", "--ws-field": "#596b85",
};
const lightSurfaces: typeof surfaces = {
  "--ws-bg": "#f1f4f9", "--ws-surface": "#ffffff", "--ws-raised": "#e4eaf2", "--ws-line": "#d7dee8",
  "--ws-ink": "#16202e", "--ws-muted": "#526077", "--ws-soft": "#37455a",
  "--ws-nav": "#ffffff", "--ws-head": "#f6f8fb", "--ws-hover": "#eff3f8", "--ws-edge": "#b9c4d3", "--ws-field": "#8492a6",
};
export const accents = {
  "--ws-accent": "#ff8a5f", "--ws-fill": "#ff8a5f", "--ws-fill-hover": "#ffa582", "--ws-fill-ink": "#1c0f08", "--ws-link": "#ffb496",
  "--ws-tint": "#46291d", "--ws-tint-hover": "#573424", "--ws-tint-edge": "#7d4a34", "--ws-tint-ink": "#ffc4a9",
};

type Rgb = [number, number, number];
type Oklch = [lightness: number, chroma: number, hue: number];
const GREY = .035;

const parse = (hex: string) => [1, 3, 5].map(at => parseInt(hex.slice(at, at + 2), 16)) as Rgb;
const linear = (value: number) => (value /= 255) <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4;
const luminance = (rgb: Rgb) => .2126 * linear(rgb[0]) + .7152 * linear(rgb[1]) + .0722 * linear(rgb[2]);
const ratio = (a: number, b: number) => (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
export const contrast = (a: string, b: string) => ratio(luminance(parse(a)), luminance(parse(b)));

function toLab(rgb: Rgb): [number, number, number] {
  const [r, g, b] = rgb.map(linear);
  const l = Math.cbrt(.4122214708 * r + .5363325363 * g + .0514459929 * b);
  const m = Math.cbrt(.2119034982 * r + .6806995451 * g + .1073969566 * b);
  const s = Math.cbrt(.0883024619 * r + .2817188376 * g + .6299787005 * b);
  return [.2104542553 * l + .793617785 * m - .0040720468 * s, 1.9779984951 * l - 2.428592205 * m + .4505937099 * s, .0259040371 * l + .7827717662 * m - .808675766 * s];
}
function toOklch(rgb: Rgb): Oklch {
  const [lightness, a, b] = toLab(rgb);
  return [lightness, Math.hypot(a, b), (Math.atan2(b, a) * 180 / Math.PI + 360) % 360];
}
function toHex([lightness, chroma, hue]: Oklch): string {
  // Lowers the chroma until the colour exists on a normal screen.
  for (; ; chroma -= .004) {
    const a = Math.max(0, chroma) * Math.cos(hue * Math.PI / 180), b = Math.max(0, chroma) * Math.sin(hue * Math.PI / 180);
    const l = (lightness + .3963377774 * a + .2158037573 * b) ** 3, m = (lightness - .1055613458 * a - .0638541728 * b) ** 3, s = (lightness - .0894841775 * a - 1.291485548 * b) ** 3;
    const rgb = [4.0767416621 * l - 3.3077115913 * m + .2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - .3413193965 * s, -.0041960863 * l - .7034186147 * m + 1.707614701 * s];
    if (chroma > 0 && rgb.some(value => value < -.002 || value > 1.002)) continue;
    return `#${rgb.map(value => {
      const level = Math.min(1, Math.max(0, value));
      return Math.round((level <= .0031308 ? level * 12.92 : 1.055 * level ** (1 / 2.4) - .055) * 255).toString(16).padStart(2, "0");
    }).join("")}`;
  }
}

export function brandTheme({ accent, base, highlight, mode }: BrandTheme): Record<string, string> {
  const [lightness, chroma, hue] = toOklch(parse(accent)), [baseLightness, baseChroma, baseHue] = toOklch(parse(base)), [, softChroma, softHue] = toOklch(parse(highlight));
  const grey = chroma < GREY, light = mode === "light", theme: Record<string, string> = {};
  for (const [name, hex] of Object.entries(light ? lightSurfaces : surfaces)) {
    const [l, c] = toOklch(parse(hex));
    theme[name] = toHex([l, baseChroma < GREY ? c * .15 : c * 1.4, baseHue]);
  }
  const tint = (l: number) => toHex([l, baseChroma < GREY ? Math.min(baseChroma, .006) : baseChroma, baseHue]);
  const at = (l: number, c = chroma) => toHex([l, grey ? Math.min(c, .006) : c, hue]);
  const soft = (l: number, c: number) => toHex([l, Math.min(c, softChroma < GREY ? .006 : softChroma), softHue]);
  /** Moves a colour away from what is behind it until it can be read there. */
  const readable = (l: number, behind: string, least: number, make: (l: number) => string) => {
    while ((light ? l > .1 : l < .97) && contrast(make(l), theme[behind]) < least) l += light ? -.01 : .01;
    return l;
  };

  // Text and icons in the brand colour. On a light page a pale one turns muddy, so the darker brand colour takes over there.
  if (light && lightness > .74 && baseLightness < .6) theme["--ws-accent"] = tint(readable(baseLightness, "--ws-raised", 4.5, tint));
  else theme["--ws-accent"] = at(readable(grey ? light ? .25 : .92 : light ? Math.min(lightness, .62) : Math.max(lightness, .6), "--ws-raised", 4.5, at));
  theme["--ws-link"] = soft(readable(light ? .5 : .84, "--ws-raised", 4.5, l => soft(l, light ? .16 : .1)), light ? .16 : .1);

  // Buttons stay as close to the logo as they can: white text if it reads well, otherwise dark text.
  const dark = at(.19, Math.min(chroma, .03));
  let fill = readable(grey ? light ? .25 : .92 : lightness, "--ws-surface", light ? 1.3 : 2, at);
  const white = contrast(at(fill), "#ffffff") >= 4.5;
  while (!white && fill < .97 && contrast(at(fill), dark) < 4.6) fill += .01;
  theme["--ws-fill"] = at(fill);
  theme["--ws-fill-ink"] = white ? "#ffffff" : dark;
  theme["--ws-fill-hover"] = at(white || light ? fill - .04 : Math.min(.98, fill + .05));

  if (light) {
    Object.assign(theme, { "--ws-tint": soft(.95, .035), "--ws-tint-hover": soft(.915, .055), "--ws-tint-edge": soft(.83, .09) });
    theme["--ws-tint-ink"] = soft(readable(.45, "--ws-tint-hover", 5, l => soft(l, .14)), .14);
  } else for (const name of ["--ws-tint", "--ws-tint-hover", "--ws-tint-edge", "--ws-tint-ink"] as const) {
    const [l, c] = toOklch(parse(accents[name]));
    theme[name] = soft(l, c);
  }
  return theme;
}

/** The style sheet for one workspace. Dialogs open outside the page, so the colours sit on the root. */
export function brandCss(brand: BrandTheme) {
  const theme = brandTheme(brand);
  const colours = {
    ...theme,
    // Shared styles read these with the OrbitFlow colour as the fallback, so they exist only for a brand.
    "--brand": theme["--ws-accent"], "--brand-ink": theme["--ws-nav"], "--brand-soft": theme["--ws-tint-ink"],
    "--brand-tint": theme["--ws-tint"], "--brand-tint-hover": theme["--ws-tint-hover"], "--brand-tint-edge": theme["--ws-tint-edge"],
    "--brand-text": theme["--ws-soft"], "--brand-hint": theme["--ws-muted"], "--brand-panel": theme["--ws-surface"],
    "--brand-input": theme["--ws-bg"], "--brand-edge": theme["--ws-edge"], "--brand-line": theme["--ws-line"],
    "--orange": theme["--ws-accent"], "--ring": theme["--ws-accent"], "--input": theme["--ws-edge"], "--border": theme["--ws-line"],
    "--primary": theme["--ws-fill"], "--primary-foreground": theme["--ws-fill-ink"],
    "--accent": theme["--ws-raised"], "--accent-foreground": theme["--ws-ink"], "--glass-popover": theme["--ws-surface"],
    ...(brand.mode === "light" && {
      "--background": theme["--ws-bg"], "--foreground": theme["--ws-ink"], "--card": theme["--ws-surface"], "--card-foreground": theme["--ws-ink"],
      "--popover": theme["--ws-surface"], "--popover-foreground": theme["--ws-ink"], "--secondary": theme["--ws-raised"], "--secondary-foreground": theme["--ws-ink"],
      "--muted": theme["--ws-raised"], "--muted-foreground": theme["--ws-muted"], "--brand-input": theme["--ws-surface"],
    }),
  };
  return `:root:root{${Object.entries(colours).map(([name, value]) => `${name}:${value}`).join(";")}}body.orbit-ui{background:${theme["--ws-bg"]}}`;
}

export type Pixels = { data: Uint8ClampedArray; width: number; height: number };

const corners = ({ width, height }: Pixels) => [0, width - 1, (height - 1) * width, height * width - 1].map(pixel => pixel * 4);
const gap = (data: Uint8ClampedArray, a: number, b: number) => Math.max(...[0, 1, 2].map(i => Math.abs(data[a + i] - data[b + i])));
const isClear = (data: Uint8ClampedArray, at: number) => data[at + 3] < 20;
const isWhite = (data: Uint8ClampedArray, at: number) => isClear(data, at) || Math.min(data[at], data[at + 1], data[at + 2]) > 243;

/** What surrounds the artwork: nothing, white, a plain light sheet, or a colour that belongs to the logo. */
function surrounding(pixels: Pixels): { kind: "clear" | "white" | "sheet" | "colour"; empty: (at: number) => boolean } {
  const { data } = pixels, ends = corners(pixels), [first] = ends;
  if (ends.every(at => isClear(data, at))) return { kind: "clear", empty: at => isClear(data, at) };
  if (ends.every(at => isWhite(data, at))) return { kind: "white", empty: at => isWhite(data, at) };
  const [lightness, chroma] = toOklch([data[first], data[first + 1], data[first + 2]]);
  const plain = lightness > .85 && chroma < .03 && ends.every(at => data[at + 3] > 235 && gap(data, at, first) < 24);
  // Shadows and faint watermarks count as part of the sheet.
  return plain ? { kind: "sheet", empty: at => gap(data, at, first) < 56 } : { kind: "colour", empty: at => isClear(data, at) };
}

/** The artwork without the empty margin around it, or null when there is no artwork. */
export function logoBox(pixels: Pixels) {
  const { width, height } = pixels, { kind, empty } = surrounding(pixels);
  let left = width, top = height, right = -1, bottom = -1;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    if (empty((y * width + x) * 4)) continue;
    if (x < left) left = x;
    if (x > right) right = x;
    if (y < top) top = y;
    if (y > bottom) bottom = y;
  }
  if (right < 0) return null;
  if (kind === "colour") return { x: 0, y: 0, width, height };
  if (kind === "sheet") {
    // Soft shadows reach past the artwork, so a small margin keeps them.
    const margin = Math.round(Math.max(right - left, bottom - top) * .06);
    left = Math.max(0, left - margin);
    top = Math.max(0, top - margin);
    right = Math.min(width - 1, right + margin);
    bottom = Math.min(height - 1, bottom + margin);
  }
  return { x: left, y: top, width: right - left + 1, height: bottom - top + 1 };
}

/** Turns the light sheet behind a logo white, so its edges disappear on a white menu. The artwork keeps its colours. */
export function whitenSheet(pixels: Pixels) {
  if (surrounding(pixels).kind !== "sheet") return;
  const { data } = pixels, ends = corners(pixels), [sheet] = ends;
  const paper = [0, 1, 2].map(i => data[sheet + i]), lift = paper.map((_, i) => 255 / (Math.min(...ends.map(at => data[at + i])) - 8));
  for (let at = 0; at < data.length; at += 4) {
    const near = 1 - Math.max(...paper.map((value, i) => Math.abs(data[at + i] - value))) / 80;
    if (near > 0) for (let i = 0; i < 3; i++) data[at + i] *= 1 + near * (lift[i] - 1) * Math.min(1, near * 1.25);
  }
}

/** The colours of the artwork, largest first. Shades that look alike count as one. */
export function logoPalette(pixels: Pixels): MeasuredColour[] {
  const { data } = pixels, { empty } = surrounding(pixels), shades = new Map<number, { count: number; sum: number[] }>();
  let total = 0;
  for (let at = 0; at < data.length; at += 4) {
    if (data[at + 3] < 128 || empty(at)) continue;
    const key = (data[at] >> 3) << 10 | (data[at + 1] >> 3) << 5 | data[at + 2] >> 3, shade = shades.get(key) ?? { count: 0, sum: [0, 0, 0] };
    shade.count++;
    for (let i = 0; i < 3; i++) shade.sum[i] += data[at + i];
    shades.set(key, shade);
    total++;
  }
  const groups: { count: number; rgb: Rgb; lab: number[] }[] = [];
  for (const { count, sum } of [...shades.values()].sort((a, b) => b.count - a.count)) {
    const rgb = sum.map(value => value / count) as Rgb, lab = toLab(rgb);
    const group = groups.find(item => Math.hypot(...lab.map((value, i) => value - item.lab[i])) < .1);
    if (group) group.count += count;
    else groups.push({ count, rgb, lab });
  }
  return groups.map(({ count, rgb }) => ({ hex: `#${rgb.map(value => Math.round(value).toString(16).padStart(2, "0")).join("")}`, share: Math.round(count / total * 100) }))
    .filter(({ share }) => share >= 1).sort((a, b) => b.share - a.share).slice(0, 8);
}

/** The colours a button can have: never white, black or grey when the logo has a real colour. */
export function livelyColours(palette: MeasuredColour[]): MeasuredColour[] {
  const lively = palette.filter(({ hex, share }) => share >= 2 && toOklch(parse(hex))[1] >= .05);
  return lively.length ? lively : palette;
}

/** The theme when Gemini does not answer: the strongest bright colour leads, and a dark one goes behind the pages. */
export function paletteColours(palette: MeasuredColour[]): BrandColours {
  const coloured = palette.map(({ hex, share }) => ({ hex, share, lch: toOklch(parse(hex)) })).filter(({ lch }) => lch[1] >= .05)
    .sort((a, b) => b.share * b.lch[1] - a.share * a.lch[1]);
  const covers = (list: typeof coloured) => list.reduce((sum, { share }) => sum + share, 0), all = covers(coloured);
  if (all < 2) return { accent: "#8a8f98", base: "#8a8f98", highlight: "#8a8f98" };
  const bright = coloured.filter(({ lch }) => lch[0] >= .42), dark = coloured.filter(({ lch }) => lch[0] < .42);
  const [main] = covers(bright) >= all * .1 ? bright : dark;
  const second = bright.find(({ share, lch }) => share >= 5 && Math.abs((lch[2] - main.lch[2] + 540) % 360 - 180) > 40);
  return { accent: main.hex, base: covers(dark) >= all * .15 ? dark[0].hex : main.hex, highlight: (second ?? main).hex };
}

export type LogoSetting = Pick<BrandLogo, "mode" | "backdrop"> & { behind: ReturnType<typeof surrounding>["kind"] };
/** What the logo was drawn on, what it needs behind it, and the dashboard it suits when Gemini does not answer. */
export function logoSetting(pixels: Pixels): LogoSetting {
  const { data } = pixels, { kind, empty } = surrounding(pixels), nav = luminance(parse(surfaces["--ws-nav"]));
  if (kind === "white" || kind === "sheet") return { behind: kind, backdrop: "light", mode: "light" };
  if (kind === "colour") return { behind: kind, backdrop: "none", mode: toOklch([data[0], data[1], data[2]])[0] > .42 ? "light" : "dark" };
  let total = 0, unseenOnDark = 0, unseenOnWhite = 0;
  for (let at = 0; at < data.length; at += 4) {
    if (data[at + 3] < 128 || empty(at)) continue;
    const light = luminance([data[at], data[at + 1], data[at + 2]]);
    total++;
    if (ratio(light, nav) < 3) unseenOnDark++;
    if (ratio(light, 1) < 1.35) unseenOnWhite++;
  }
  const mode = unseenOnDark > unseenOnWhite ? "light" : "dark";
  return { behind: kind, backdrop: Math.max(unseenOnDark, unseenOnWhite) > total * .08 ? mode : "none", mode };
}
