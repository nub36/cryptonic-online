import type { ButtonHTMLAttributes, PropsWithChildren } from "react";
import { cn } from "../lib/utils";

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "ghost" | "danger";
  size?: "sm" | "md" | "lg";
};

export function Button({
  children,
  className,
  variant = "secondary",
  size = "md",
  ...props
}: PropsWithChildren<ButtonProps>) {
  return (
    <button
      className={cn(
        "inline-flex items-center justify-center gap-2 rounded-lg font-medium transition focus:outline-none focus:ring-2 focus:ring-terminal-cyan/40 disabled:pointer-events-none disabled:opacity-50",
        variant === "primary" &&
          "bg-terminal-cyan text-terminal-950 shadow-glow hover:bg-cyan-300",
        variant === "secondary" &&
          "border border-white/10 bg-white/[0.045] text-slate-200 hover:border-white/20 hover:bg-white/[0.08]",
        variant === "ghost" && "text-slate-400 hover:bg-white/[0.06] hover:text-slate-100",
        variant === "danger" && "bg-terminal-red/90 text-white hover:bg-terminal-red",
        size === "sm" && "h-8 px-3 text-xs",
        size === "md" && "h-10 px-4 text-sm",
        size === "lg" && "h-12 px-5 text-sm",
        className
      )}
      {...props}
    >
      {children}
    </button>
  );
}
