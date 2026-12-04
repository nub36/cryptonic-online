import { X } from "lucide-react";
import type { PropsWithChildren, ReactNode } from "react";
import { Button } from "./button";
import { Card } from "./card";

export function BottomSheet({
  open,
  title,
  eyebrow,
  onClose,
  children
}: PropsWithChildren<{
  open: boolean;
  title: string;
  eyebrow?: string;
  onClose: () => void;
  children: ReactNode;
}>) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-black/75 backdrop-blur-sm sm:items-center sm:p-4">
      <Card className="max-h-[88dvh] w-full max-w-3xl overflow-hidden rounded-t-2xl sm:rounded-xl">
        <div className="mx-auto mt-2 h-1 w-10 rounded-full bg-white/15 sm:hidden" />
        <div className="flex items-start justify-between gap-3 border-b border-white/[0.07] px-4 py-3 sm:px-5 sm:py-4">
          <div className="min-w-0">
            {eyebrow ? (
              <div className="mb-0.5 text-[9px] font-semibold uppercase tracking-[0.16em] text-slate-500">
                {eyebrow}
              </div>
            ) : null}
            <h2 className="truncate text-base font-semibold text-white">{title}</h2>
          </div>
          <Button variant="ghost" size="sm" onClick={onClose} aria-label="Закрыть">
            <X className="h-4 w-4" />
          </Button>
        </div>
        <div className="max-h-[calc(88dvh-72px)] overflow-y-auto overflow-x-hidden p-3 sm:p-5">
          {children}
        </div>
      </Card>
    </div>
  );
}
