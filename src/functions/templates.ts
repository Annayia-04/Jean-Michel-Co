import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import {
  createTemplate,
  deleteTemplate,
  listTemplates,
  templateForFill,
  templateSource,
} from "@/server/templates";
import { requireUser } from "./auth";

const field = z
  .string()
  .trim()
  .min(1, "Donnez un nom à chaque champ.")
  .max(80)
  .regex(/^[^{}[\]]+$/, "Pas d'accolades ni de crochets dans un nom de champ.");

export const tplSource = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ documentId: z.string().uuid() }))
  .handler(({ data }) => templateSource(data.documentId));

export const tplCreate = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      documentId: z.string().uuid(),
      name: z.string().trim().min(2, "Donnez un nom au modèle.").max(120),
      variables: z.array(z.object({ label: z.string().regex(/^[A-Z_]+_\d+$/), field })).max(200),
      passages: z.array(z.object({ text: z.string().min(2).max(500), field })).max(100),
    }),
  )
  .handler(({ data, context }) => createTemplate(data, context.user.id));

export const tplList = createServerFn({ method: "GET" })
  .middleware([requireUser])
  .handler(() => listTemplates());

export const tplForFill = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ id: z.string().uuid() }))
  .handler(({ data }) => templateForFill(data.id));

export const tplDelete = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ id: z.string().uuid() }))
  .handler(async ({ data }) => {
    await deleteTemplate(data.id);
    return { ok: true };
  });
