import { redirect } from "next/navigation";

// "Get started" is the registration CTA — send the user straight to sign-up.
export default function GetStartedPage() {
  redirect("/register");
}
