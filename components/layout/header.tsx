import * as React from "react";
import { Menu, ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";

export function Header({
  onMenuClick,
  onLogoClick,
}: {
  onMenuClick?: () => void;
  onLogoClick?: () => void;
}) {
  return (
    <header className="h-20 flex items-center justify-between px-6 bg-background/80 backdrop-blur-md sticky top-0 z-40">
      <button
        onClick={onLogoClick}
        className="group flex items-center gap-1.5 text-[15px] font-bold tracking-tight text-foreground hover:text-foreground/95 rounded-lg px-2 py-1 -ml-2 transition-all duration-150 ease-out hover:bg-neutral-500/5 active:bg-neutral-500/10 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 cursor-pointer select-none"
        aria-label="Toggle Today's Schedule"
      >
        <span role="img" aria-label="book-emoji" className="text-[17px] leading-none select-none transition-transform duration-150 group-hover:scale-105">📖</span>
        <span className="font-semibold text-neutral-850 dark:text-neutral-100">StudyFlow</span>
        <ChevronDown className="h-3 w-3 text-muted-foreground/30 opacity-0 -translate-y-[0.5px] -translate-x-1 group-hover:opacity-100 group-hover:translate-x-0 transition-all duration-150 ease-out shrink-0" />
      </button>
      <Button variant="ghost" size="icon" onClick={onMenuClick} className="hover:bg-neutral-500/5 active:scale-[0.97] transition-all duration-150 rounded-lg">
        <Menu className="h-5 w-5 text-muted-foreground hover:text-foreground transition-colors duration-150" />
        <span className="sr-only">Open Menu</span>
      </Button>
    </header>
  );
}
