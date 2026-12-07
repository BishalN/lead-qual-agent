import Link from "next/link";
import { ThemeToggle } from "@/components/theme-toggle";
import { buttonVariants } from "@/components/ui/button";

export function SiteHeader() {
  return (
    <header className="sticky top-0 z-10 border-b bg-background/80 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-6">
        <Link href="/" className="font-semibold tracking-tight">
          lead-qual-agent
        </Link>
        <nav className="flex items-center gap-1">
          <Link href="/demo" className={buttonVariants({ variant: "ghost", size: "sm" })}>
            Demo
          </Link>
          <Link href="/inbox" className={buttonVariants({ variant: "ghost", size: "sm" })}>
            Inbox
          </Link>
          <ThemeToggle />
        </nav>
      </div>
    </header>
  );
}
