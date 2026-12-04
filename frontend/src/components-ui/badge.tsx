import type { PropsWithChildren } from "react";
import { cn } from "../lib/utils";

export function Badge({
  children,
  tone = "neutral",
  className
}: PropsWithChildren<{
  tone?: "neutral" | "green" | "red" | "blue" | "amber";
  className?: string;
}>) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-md border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.12em]",
        tone === "neutral" && "border-white/10 bg-white/[0.05] text-slate-400",
        tone === "green" && "border-terminal-green/20 bg-terminal-green/10 text-terminal-green",
        tone === "red" && "border-terminal-red/20 bg-terminal-red/10 text-terminal-red",
        tone === "blue" && "border-terminal-blue/20 bg-terminal-blue/10 text-blue-300",
        tone === "amber" && "border-terminal-amber/20 bg-terminal-amber/10 text-terminal-amber",
        className
      )}
    >
      {children}
    </span>
  );
}
