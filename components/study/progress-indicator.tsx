import * as React from "react";
import { cn } from "@/lib/utils";

interface ProgressIndicatorProps {
  completed: number;
  total: number;
  className?: string;
}

export function ProgressIndicator({ completed, total, className }: ProgressIndicatorProps) {
  return (
    <div
      className={cn("flex flex-col gap-3", className)}
      role="progressbar"
      aria-valuenow={completed}
      aria-valuemin={0}
      aria-valuemax={total}
      aria-label={`${completed} of ${total} sessions completed`}
    >
      <div className="flex gap-2 items-end h-8" aria-hidden="true">
        {Array.from({ length: total }).map((_, i) => (
          <div
            key={i}
            className={cn(
              "w-full bg-primary rounded-t-sm transition-all duration-300",
              i < completed ? "h-full" : "h-[20%] opacity-20"
            )}
          />
        ))}
      </div>
      <p className="text-sm font-medium text-center" aria-live="polite">
        {completed} / {total} Sessions Completed
      </p>
    </div>
  );
}
