import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { authClient } from "@/lib/auth-client";
import {
  MIN_PASSWORD_LENGTH,
  changePasswordSchema,
  type ChangePasswordValues,
} from "@/lib/user-schema";

export function ChangeOwnPassword() {
  const form = useForm<ChangePasswordValues>({
    resolver: zodResolver(changePasswordSchema),
    defaultValues: { currentPassword: "", newPassword: "", confirm: "" },
  });

  return (
    <div className="rounded-lg border border-border bg-card p-5">
      <h2 className="font-display text-xl font-semibold">Changer mon mot de passe</h2>
      <Form {...form}>
        <form
          onSubmit={form.handleSubmit(async ({ currentPassword, newPassword }) => {
            const { error } = await authClient.changePassword({
              currentPassword,
              newPassword,
              revokeOtherSessions: true,
            });
            if (error) {
              form.setError("currentPassword", { message: "Mot de passe actuel incorrect." });
              return;
            }
            form.reset();
            toast.success("Mot de passe modifié.");
          })}
          className="mt-4 space-y-4"
        >
          {(
            [
              ["currentPassword", "Mot de passe actuel", "current-password"],
              [
                "newPassword",
                `Nouveau mot de passe (${MIN_PASSWORD_LENGTH} caractères min.)`,
                "new-password",
              ],
              ["confirm", "Confirmer le nouveau mot de passe", "new-password"],
            ] as const
          ).map(([name, label, autoComplete]) => (
            <FormField
              key={name}
              control={form.control}
              name={name}
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{label}</FormLabel>
                  <FormControl>
                    <Input type="password" autoComplete={autoComplete} {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          ))}
          <Button type="submit" disabled={form.formState.isSubmitting}>
            Enregistrer
          </Button>
        </form>
      </Form>
    </div>
  );
}
