"use client";

import { useActionState, useEffect, useState } from "react";
import { useFormStatus } from "react-dom";
import {
  Loader2,
  Mail,
  Lock,
  SunMoon,
  UserRound,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PasswordInput } from "@/components/ui/password-input";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { Badge } from "@/components/ui/badge";
import { ThemeHint, ThemeSwitcher } from "@/components/ui/theme-switcher";
import {
  updateProfileAction,
  changePasswordAction,
  changeEmailAction,
  type ProfileActionResult,
} from "@/lib/profile/actions";
import { useAuthStore } from "@/stores/auth-store";
import { toast } from "@/lib/toast";
import { AvatarUploader } from "@/components/profile/avatar-uploader";

function SubmitButton({ label }: { label: string }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" disabled={pending}>
      {pending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
      {label}
    </Button>
  );
}

export function ProfilePageClient() {
  const user = useAuthStore((s) => s.user);
  const setUser = useAuthStore((s) => s.setUser);

  const [profileState, profileAction] = useActionState<
    ProfileActionResult | null,
    FormData
  >(updateProfileAction, null);
  const [passwordState, passwordAction] = useActionState<
    ProfileActionResult | null,
    FormData
  >(changePasswordAction, null);
  const [emailState, emailAction] = useActionState<
    ProfileActionResult | null,
    FormData
  >(changeEmailAction, null);

  // Controlled fields for profile form — seeded from the store.
  const [firstName, setFirstName] = useState(user?.first_name ?? "");
  const [lastName, setLastName] = useState(user?.last_name ?? "");
  const [phone, setPhone] = useState(user?.phone ?? "");
  const [newEmail, setNewEmail] = useState("");

  // Re-sync when the store changes (after server revalidation). Previous-
  // prop tracker keyed on the user's identity → fires exactly once per real
  // change, with no useEffect.
  const userIdentity = user
    ? `${user.id}:${user.first_name}:${user.last_name}:${user.phone ?? ""}`
    : null;
  const [prevUserIdentity, setPrevUserIdentity] = useState<string | null>(userIdentity);
  if (user && userIdentity !== prevUserIdentity) {
    setPrevUserIdentity(userIdentity);
    setFirstName(user.first_name);
    setLastName(user.last_name);
    setPhone(user.phone ?? "");
  }

  // On a successful profile update, mirror values into the Zustand store so
  // the header avatar/name refresh without a page reload.
  useEffect(() => {
    if (!profileState) return;
    if (!profileState.ok) {
      toast.error("Couldn't update your profile", {
        description: profileState.error,
      });
      return;
    }
    toast.success(profileState.message ?? "Profile updated");
    if (user) {
      setUser({
        ...user,
        first_name: firstName,
        last_name: lastName,
        phone: phone || null,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profileState]);

  useEffect(() => {
    if (!emailState) return;
    if (!emailState.ok) {
      toast.error("Couldn't change your email", {
        description: emailState.error,
      });
      return;
    }
    toast.success("Confirmation email sent", {
      description: emailState.message,
    });
  }, [emailState]);

  useEffect(() => {
    if (!passwordState) return;
    if (!passwordState.ok) {
      toast.error("Couldn't change your password", {
        description: passwordState.error,
      });
      return;
    }
    toast.success("Password changed");
  }, [passwordState]);

  if (!user) {
    return (
      <div className="flex justify-center py-24">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  const initials = `${user.first_name[0] ?? ""}${user.last_name[0] ?? ""}`.toUpperCase();

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h1 className="text-xl font-bold text-foreground sm:text-2xl">My profile</h1>
        <p className="text-sm text-muted-foreground">
          Manage your personal information and account security
        </p>
      </div>

      {/* Identity card — avatar + summary */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <UserRound className="h-4 w-4 text-primary" />
            Profile Photo
          </CardTitle>
          <CardDescription>
            This appears in the header and on receipts you issue.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <AvatarUploader
            userId={user.id}
            initials={initials}
            currentAvatarUrl={user.avatar_url}
          />
        </CardContent>
      </Card>

      {/* Personal info */}
      {/* Settings needs the manage_features permission; every member of staff
          can reach this page, so the theme is offered here too. */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <SunMoon className="h-4 w-4 text-primary" />
            Theme
          </CardTitle>
          <CardDescription>
            Choose how StorePilot looks for you. System matches your device and
            changes along with it.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <ThemeSwitcher className="max-w-md" />
          <ThemeHint />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Personal Information</CardTitle>
          <CardDescription>
            Your name and phone number. Your role is set by your administrator.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form action={profileAction} className="space-y-4">

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="firstName">First Name</Label>
                <Input
                  id="firstName"
                  name="firstName"
                  value={firstName}
                  onChange={(e) => setFirstName(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="lastName">Last Name</Label>
                <Input
                  id="lastName"
                  name="lastName"
                  value={lastName}
                  onChange={(e) => setLastName(e.target.value)}
                  required
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="phone">Phone</Label>
              <Input
                id="phone"
                name="phone"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="e.g. +233 24 123 4567"
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Role</Label>
                <div className="flex h-10 items-center px-3 rounded-md border border-input bg-muted/40 text-sm">
                  <Badge variant="secondary" className="capitalize">
                    {user.role.replace(/_/g, " ")}
                  </Badge>
                </div>
              </div>
              <div className="space-y-1.5">
                <Label>Account Status</Label>
                <div className="flex h-10 items-center px-3 rounded-md border border-input bg-muted/40 text-sm">
                  <Badge variant={user.is_active ? "success" : "destructive"}>
                    {user.is_active ? "Active" : "Inactive"}
                  </Badge>
                </div>
              </div>
            </div>

            <Separator />

            <div className="flex justify-end">
              <SubmitButton label="Save Changes" />
            </div>
          </form>
        </CardContent>
      </Card>

      {/* Email change */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Mail className="h-4 w-4 text-primary" />
            Email Address
          </CardTitle>
          <CardDescription>
            Changing your email requires confirmation. We&apos;ll send a link to
            the new address.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form action={emailAction} className="space-y-4">

            <div className="space-y-1.5">
              <Label>Current Email</Label>
              <Input value={user.email} disabled readOnly />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="newEmail">New Email</Label>
              <Input
                id="newEmail"
                name="newEmail"
                type="email"
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                placeholder="new@example.com"
                required
                autoComplete="email"
              />
            </div>

            <Separator />

            <div className="flex justify-end">
              <SubmitButton label="Send Confirmation" />
            </div>
          </form>
        </CardContent>
      </Card>

      {/* Password change */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Lock className="h-4 w-4 text-primary" />
            Change Password
          </CardTitle>
          <CardDescription>
            Use at least 8 characters. You&apos;ll stay signed in after changing.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form action={passwordAction} className="space-y-4" key={passwordState?.ok ? "reset" : "form"}>

            <div className="space-y-1.5">
              <Label htmlFor="currentPassword">Current Password</Label>
              <PasswordInput
                id="currentPassword"
                name="currentPassword"
                required
                autoComplete="current-password"
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="newPassword">New Password</Label>
                <PasswordInput
                  id="newPassword"
                  name="newPassword"
                  required
                  minLength={8}
                  autoComplete="new-password"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="confirmPassword">Confirm New Password</Label>
                <PasswordInput
                  id="confirmPassword"
                  name="confirmPassword"
                  required
                  minLength={8}
                  autoComplete="new-password"
                />
              </div>
            </div>

            <Separator />

            <div className="flex justify-end">
              <SubmitButton label="Update Password" />
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
