import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { acceptSuggestion, ignoreSuggestion, listSuggestions } from "@/server/mail-suggestions";
import { requireUser } from "./auth";

// Pièces jointes reçues par e-mail et proposées à l'import (validation une par une).

export const mailList = createServerFn({ method: "GET" })
  .middleware([requireUser])
  .handler(() => listSuggestions());

export const mailAccept = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ id: z.string().uuid() }))
  .handler(({ data, context }) => acceptSuggestion(data.id, context.user.id));

export const mailIgnore = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ id: z.string().uuid() }))
  .handler(async ({ data }) => {
    await ignoreSuggestion(data.id);
    return { ok: true };
  });
