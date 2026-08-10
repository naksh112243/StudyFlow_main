import * as React from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Button } from "@/components/ui/button";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import { Play, Coffee, X } from "lucide-react";

export interface RecoveryDialogProps {
  isOpen: boolean;
  onClose: () => void;
  subjectName: string;
  onRecoverDay: () => void;
  onTakeBreak: () => void;
}

export function RecoveryDialog({
  isOpen,
  onClose,
  subjectName,
  onRecoverDay,
  onTakeBreak,
}: RecoveryDialogProps) {
  const containerRef = useFocusTrap(isOpen);
  const reduceMotion = useReducedMotion();
  const titleId = React.useId();
  const descriptionId = React.useId();

  React.useEffect(() => {
    if (isOpen) {
      document.body.style.overflow = "hidden";
      const handleKeyDown = (e: KeyboardEvent) => {
        if (e.key === "Escape") {
          onClose();
        }
      };
      document.addEventListener("keydown", handleKeyDown);
      return () => {
        document.body.style.overflow = "unset";
        document.removeEventListener("keydown", handleKeyDown);
      };
    } else {
      document.body.style.overflow = "unset";
    }
  }, [isOpen, onClose]);

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center px-4">
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            className="fixed inset-0 bg-black/40 backdrop-blur-sm"
            onClick={onClose}
            aria-hidden="true"
          />

          {/* Dialog content */}
          <motion.div
            ref={containerRef}
            role="alertdialog"
            aria-modal="true"
            aria-labelledby={titleId}
            aria-describedby={descriptionId}
            tabIndex={-1}
            initial={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.95, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.95, y: 10 }}
            transition={reduceMotion ? { duration: 0 } : { type: "spring", duration: 0.3 }}
            className="relative w-full max-w-sm rounded-3xl bg-background border border-border p-6 shadow-2xl overflow-hidden"
          >
            {/* Header / Accent Bar */}
            <div className="absolute top-0 left-0 right-0 h-1.5 bg-gradient-to-r from-blue-500 to-emerald-500" />

            <h3 id={titleId} className="mb-2 mt-2 text-xl font-semibold tracking-tight text-foreground">
              You skipped &ldquo;{subjectName}&rdquo;
            </h3>
            
            <p id={descriptionId} className="mb-6 text-sm text-muted-foreground font-medium">
              How would you like to continue? StudyFlow is ready to adjust your routine.
            </p>

            {/* Action buttons stack */}
            <div className="flex flex-col gap-3">
              {/* PRIMARY ACTION: Recover My Day */}
              <Button
                id="btn-recover-day"
                variant="default"
                size="lg"
                onClick={() => {
                  onRecoverDay();
                  onClose();
                }}
                className="w-full bg-primary hover:bg-primary/95 text-primary-foreground font-semibold shadow-md py-6 rounded-2xl flex items-center justify-center gap-2"
              >
                <Play className="h-4 w-4" />
                Recover My Day
              </Button>

              {/* SECONDARY ACTION: Take a Break */}
              <Button
                id="btn-take-break"
                variant="outline"
                size="lg"
                onClick={() => {
                  onTakeBreak();
                  onClose();
                }}
                className="w-full border-border hover:bg-secondary/40 text-foreground font-medium py-6 rounded-2xl flex items-center justify-center gap-2"
              >
                <Coffee className="h-4 w-4 text-muted-foreground" />
                Take a Break
              </Button>

              {/* TERTIARY ACTION: Cancel */}
              <Button
                id="btn-cancel-recovery"
                variant="ghost"
                size="lg"
                onClick={onClose}
                className="w-full text-muted-foreground hover:text-foreground font-medium py-4 rounded-xl flex items-center justify-center gap-1"
              >
                <X className="h-3.5 w-3.5" />
                Cancel
              </Button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
