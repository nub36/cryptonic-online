import { cn } from "../lib/utils";

export function SegmentedControl<T extends string>({
  value,
  options,
  onChange,
  className
}: {
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (value: T) => void;
  className?: string;
}) {
  return (
    <div className={cn("flex rounded-lg border border-white/[0.07] bg-terminal-950/60 p-1", className)}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          onClick={() => onChange(option.value)}
          className={cn(
            "flex-1 rounded-md px-2.5 py-1.5 text-[11px] font-medium transition",
            value === option.value
              ? "bg-white/[0.09] text-white shadow"
              : "text-slate-500 hover:text-slate-200"
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
