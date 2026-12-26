import { z } from "zod";

// How people write a number at home: the country's code, and a pattern whose group is the part that follows it.
const countries: Record<string, [code: string, local: RegExp]> = {
  IN: ["91", /^0?([6-9]\d{9})$/],
  US: ["1", /^1?([2-9]\d{2}[2-9]\d{6})$/], CA: ["1", /^1?([2-9]\d{2}[2-9]\d{6})$/],
  GB: ["44", /^0([1-9]\d{8,9})$/], IE: ["353", /^0([1-9]\d{6,8})$/],
  AT: ["43", /^0([1-9]\d{6,11})$/], BE: ["32", /^0([1-9]\d{7,8})$/], BG: ["359", /^0([1-9]\d{6,8})$/], CY: ["357", /^([29]\d{7})$/],
  CZ: ["420", /^([2-9]\d{8})$/], DE: ["49", /^0([1-9]\d{6,11})$/], DK: ["45", /^([2-9]\d{7})$/], EE: ["372", /^([3-9]\d{6,7})$/],
  ES: ["34", /^([6-9]\d{8})$/], FI: ["358", /^0([1-9]\d{5,10})$/], FR: ["33", /^0([1-9]\d{8})$/], GR: ["30", /^([26]\d{9})$/],
  HR: ["385", /^0([1-9]\d{6,8})$/], HU: ["36", /^06([1-9]\d{7,8})$/], IT: ["39", /^(3\d{8,9}|0\d{6,10})$/], LT: ["370", /^[08]([1-9]\d{7})$/],
  LU: ["352", /^([2-9]\d{5,8})$/], LV: ["371", /^([26]\d{7})$/], MT: ["356", /^([2-9]\d{7})$/], NL: ["31", /^0([1-9]\d{8})$/],
  PL: ["48", /^([1-9]\d{8})$/], PT: ["351", /^([29]\d{8})$/], RO: ["40", /^0([1-9]\d{8})$/], SE: ["46", /^0([1-9]\d{6,8})$/],
  SI: ["386", /^0([1-9]\d{7})$/], SK: ["421", /^0([1-9]\d{8})$/],
};

// The code added to a number that has none. Without a country, for example in local development, it is India's.
export const dialCode = (country: string | null) => countries[country || "IN"]?.[0] ?? null;

export const plainPhone = (typed: string) => typed.replace(/[\s()\-./]/g, "");
function international(typed: string, country: string | null) {
  // "+44 (0)20" keeps a zero that is only used at home, and "00" is another way to write "+".
  const value = plainPhone(typed.replace(/^(\s*(?:\+|00)[^(]*)\(0\)/, "$1")).replace(/^00/, "+");
  if (value.startsWith("+")) return value;
  const [code, local] = countries[country || "IN"] ?? [], number = local && value.match(local)?.[1];
  return number ? `+${code}${number}` : value;
}

export const phoneFrom = (country: string | null) => z.string().trim().transform(typed => international(typed, country))
  .pipe(z.string().regex(/^\+[1-9]\d{7,14}$/, !country || country === "IN" ? "Use a 10-digit Indian number or an international number starting with +."
    : `${dialCode(country) ? "Check the phone number. For another country, s" : "S"}tart with + and the country code.`));
