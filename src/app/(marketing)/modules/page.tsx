import { redirect } from "next/navigation";

// Modules and Features point at the same content — keep one canonical URL.
export default function ModulesPage() {
  redirect("/features");
}
