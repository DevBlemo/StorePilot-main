import type { Metadata } from "next";
import { ComingSoon } from "@/components/marketing/coming-soon";

export const metadata: Metadata = {
  title: "Blog | StorePilot",
  description: "Writing on retail, payments, and operations across Africa.",
};

export default function BlogPage() {
  return (
    <ComingSoon
      eyebrow="Blog"
      title="Writing on retail, payments, and operations."
      description="The blog is being set up. In the meantime, get in touch if you'd like to be on the announce list when it launches."
      emailTopic="blog"
    />
  );
}
