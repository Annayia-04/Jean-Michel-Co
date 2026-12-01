import { z } from "zod";

export const MIN_PASSWORD_LENGTH = 10;

// L'administrateur gère les paramètres et les comptes ; les recruteurs utilisent l'outil.
export const userRoles = ["admin", "recruteur"] as const;
export type UserRole = (typeof userRoles)[number];
export const roleLabels: Record<UserRole, string> = {
  admin: "Administrateur",
  recruteur: "Recruteur",
};

const password = z
  .string()
  .min(MIN_PASSWORD_LENGTH, `Au moins ${MIN_PASSWORD_LENGTH} caractères.`)
  .max(128);

export const newUserSchema = z.object({
  name: z.string().trim().min(2, "Indiquez le nom.").max(120),
  email: z.string().trim().toLowerCase().email("Adresse e-mail invalide."),
  password,
});
export type NewUserValues = z.infer<typeof newUserSchema>;

export const createUserSchema = newUserSchema.extend({ role: z.enum(userRoles) });
export type CreateUserValues = z.infer<typeof createUserSchema>;

export const loginSchema = z.object({
  email: z.string().trim().email("Adresse e-mail invalide."),
  password: z.string().min(1, "Indiquez votre mot de passe."),
});
export type LoginValues = z.infer<typeof loginSchema>;

export const setPasswordSchema = z.object({ id: z.string().min(1), password });

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, "Indiquez votre mot de passe actuel."),
    newPassword: password,
    confirm: z.string(),
  })
  .refine((v) => v.newPassword === v.confirm, {
    message: "Les deux mots de passe ne correspondent pas.",
    path: ["confirm"],
  });
export type ChangePasswordValues = z.infer<typeof changePasswordSchema>;

// Double authentification : code de connexion envoyé à l'adresse e-mail de secours.
export const LOGIN_CODE_MINUTES = 10;

export const backupEmailSchema = z.object({
  email: z.string().trim().toLowerCase().email("Adresse e-mail invalide.").max(254),
  password: z.string().min(1, "Indiquez votre mot de passe actuel."),
});

export const confirmBackupEmailSchema = z.object({
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, "Le code compte 6 chiffres."),
});
