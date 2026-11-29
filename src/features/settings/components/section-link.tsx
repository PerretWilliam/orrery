"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { buttonVariants } from "@/components/ui/button-variants";

/** A link between the sections of the general settings, marked when it is the one shown. */
export function SectionLink({ href, children }: { href: string; children: React.ReactNode }) {
  const current = usePathname() === href;
  return (
    <Link href={href} aria-current={current ? "page" : undefined} className={buttonVariants({ variant: current ? "secondary" : "ghost", size: "sm" })}>
      {children}
    </Link>
  );
}
