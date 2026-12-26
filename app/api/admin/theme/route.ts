import { z } from "zod";
import { LOGO_LIMIT } from "@/lib/brand";
import { backdrop, chooseTheme, colour, logoImage } from "@/lib/brand-theme";
import { body, endpoint, ownerAccess, reply } from "@/lib/operations-access";

const input = z.object({
  image: logoImage,
  palette: z.array(z.object({ hex: colour, share: z.number().int().min(1).max(100) }).strict()).min(1).max(8),
  behind: z.enum(["clear", "white", "sheet", "colour"]), backdrop,
}).strict();

// Only chooses the theme. It is saved together with the workspace.
export const POST = (request: Request) => endpoint(async () => {
  await ownerAccess();
  return reply({ theme: await chooseTheme(await body(request, input, LOGO_LIMIT + 4000)) });
});
