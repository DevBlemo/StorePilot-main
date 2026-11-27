import Link from "next/link";
import { Button } from "@/components/ui/button";

/**
 * Branded 404 — shown for any route that doesn't exist. Friendly copy, a clear
 * way back. No technical detail.
 */
export default function NotFound() {
  return (
    <div className="flex min-h-[70vh] flex-col items-center justify-center gap-5 px-6 text-center">
      <p className="text-6xl font-bold tracking-tight text-muted-foreground/50">
        404
      </p>
      <div className="max-w-md space-y-2">
        <h1 className="text-2xl font-bold tracking-tight text-foreground">
          Page not found
        </h1>
        <p className="text-sm text-muted-foreground">
          The page you&apos;re looking for doesn&apos;t exist or may have moved.
        </p>
      </div>
      <Button asChild>
        <Link href="/">Back to home</Link>
      </Button>
    </div>
  );
}
