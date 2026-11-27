import { type SVGProps } from "react";

/** Cedi (₵) icon that matches lucide-react sizing conventions. */
export function CediSign({ className, ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      {...props}
    >
      {/* The ₵ character: a C with a vertical stroke */}
      <path d="M17.5 7.5A6.5 6.5 0 1 0 17.5 16.5" />
      <line x1="5" y1="12" x2="19" y2="12" />
    </svg>
  );
}
