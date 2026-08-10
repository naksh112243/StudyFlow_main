import * as React from "react";
import { AnimatePresence, motion } from "motion/react";
import { Button } from "@/components/ui/button";
import { ArrowLeft, Check, Sparkles, X } from "lucide-react";
import { RecoveryReport } from "@/lib/engine/recovery";

export interface RecoverySummaryProps {
  report: RecoveryReport | null;
  onUndo: () => void;
  onDismiss: () => void;
  isVisible: boolean;
}

export function RecoverySummary({
  report,
  onUndo,
  onDismiss,
  isVisible,
}: RecoverySummaryProps) {
  const [timeLeft, setTimeLeft] = React.useState(30);

  React.useEffect(() => {
    if (!isVisible) return;
    setTimeLeft(30);

    const interval = setInterval(() => {
      setTimeLeft((prev) => {
        if (prev <= 1) {
          clearInterval(interval);
          onDismiss();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(interval);
  }, [isVisible, onDismiss]);

  if (!report || !isVisible) return null;

  const showScores = report.beforeScore > 0 && report.afterScore > 0;

  return (
    <AnimatePresence>
      <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-40 w-full max-w-sm px-4">
        <motion.div
          initial={{ opacity: 0, y: 50, scale: 0.95 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 30, scale: 0.95 }}
          transition={{ type: "spring", stiffness: 350, damping: 25 }}
          className="relative rounded-3xl border border-border bg-card p-5 shadow-2xl overflow-hidden flex flex-col gap-4"
        >
          {/* Top Line & Title */}
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="p-1.5 rounded-lg bg-emerald-500/10 text-emerald-500">
                <Sparkles className="h-4 w-4" />
              </div>
              <h4 className="font-semibold text-sm tracking-tight text-foreground">
                Schedule Recovered
              </h4>
            </div>
            <button
              onClick={onDismiss}
              className="p-1 rounded-full text-muted-foreground hover:text-foreground hover:bg-secondary/40 transition-colors"
              title="Dismiss"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Score Change Visual (only for Recover My Day) */}
          {showScores && (
            <div className="bg-secondary/30 rounded-2xl p-3 flex items-center justify-between border border-border/40">
              <span className="text-xs text-muted-foreground font-medium">Schedule Quality</span>
              <div className="flex items-center gap-2 font-mono">
                <span className="text-muted-foreground line-through text-xs">{report.beforeScore}</span>
                <span className="text-foreground font-bold text-sm">→</span>
                <span className="text-emerald-500 font-bold text-sm bg-emerald-500/10 px-2 py-0.5 rounded-lg">
                  {report.afterScore}
                </span>
              </div>
            </div>
          )}

          {/* List of changes */}
          <div className="flex flex-col gap-1.5">
            {report.changes.map((change, idx) => (
              <div key={idx} className="flex items-start gap-2 text-xs font-medium text-muted-foreground">
                <span className="text-emerald-500 shrink-0 mt-0.5">
                  <Check className="h-3 w-3" />
                </span>
                <span>{change}</span>
              </div>
            ))}
          </div>

          {/* Undo and Countdown Area */}
          <div className="flex items-center justify-between gap-3 pt-2 border-t border-border/50">
            <div className="flex flex-col gap-1">
              <span className="text-[10px] uppercase font-bold tracking-wider text-muted-foreground">
                Atomically Undo
              </span>
              <span className="text-xs text-muted-foreground font-medium">
                Expires in {timeLeft}s
              </span>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={onUndo}
              className="border-border hover:bg-secondary/40 rounded-xl h-9 flex items-center gap-1.5 text-xs font-semibold"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Undo
            </Button>
          </div>

          {/* Animated progress bar countdown */}
          <div className="absolute bottom-0 left-0 right-0 h-1 bg-border/40">
            <motion.div
              initial={{ width: "100%" }}
              animate={{ width: "0%" }}
              transition={{ duration: 30, ease: "linear" }}
              className="h-full bg-primary"
            />
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
