"use client";

import * as React from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { X, Calendar } from "lucide-react";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import { useEngineStore } from "@/store/engine-store";
import { TodaySchedule } from "./todays-schedule";
import { cn } from "@/lib/utils";

export interface ScheduleOverlayProps {
  isOpen: boolean;
  onClose: () => void;
}

export function ScheduleOverlay({ isOpen, onClose }: ScheduleOverlayProps) {
  const containerRef = useFocusTrap(isOpen);
  const reduceMotion = useReducedMotion();
  
  const items = useEngineStore((state) => state.items);
  const todayOriginalItems = useEngineStore((state) => state.todayOriginalItems);
  const todayOriginalGeneratedAt = useEngineStore((state) => state.todayOriginalGeneratedAt);

  const [activeTab, setActiveTab] = React.useState<'current' | 'original'>('current');

  // Verify if today's schedule has been modified
  const isModified = React.useMemo(() => {
    if (!items || !todayOriginalItems || todayOriginalItems.length === 0) return false;
    if (items.length !== todayOriginalItems.length) return true;
    for (let i = 0; i < items.length; i++) {
      const a = items[i];
      const b = todayOriginalItems[i];
      if (a.id !== b.id) return true;
      if (a.startTime !== b.startTime) return true;
      if (a.endTime !== b.endTime) return true;
      if (a.durationMinutes !== b.durationMinutes) return true;
      
      const aStatus = "status" in a ? a.status : undefined;
      const bStatus = "status" in b ? b.status : undefined;
      if (aStatus !== bStatus) return true;
    }
    return false;
  }, [items, todayOriginalItems]);

  // Reset tab to 'current' if no modification is present
  React.useEffect(() => {
    if (!isModified) {
      setActiveTab('current');
    }
  }, [isModified]);

  const displayedItems = activeTab === 'original' && todayOriginalItems ? todayOriginalItems : items;

  const completedCount = React.useMemo(() => {
    return displayedItems.filter((i) => "status" in i && i.status === "completed").length;
  }, [displayedItems]);
  const totalCount = React.useMemo(() => {
    return displayedItems.filter((i) => "status" in i).length;
  }, [displayedItems]);

  const titleId = React.useId();
  const descriptionId = React.useId();

  // Get current formatted date
  const formattedDate = React.useMemo(() => {
    return new Date().toLocaleDateString("en-US", {
      weekday: "long",
      month: "short",
      day: "numeric",
    });
  }, [isOpen]);

  // Format the generation time for the original morning plan
  const formattedGeneratedAt = React.useMemo(() => {
    if (!todayOriginalGeneratedAt) return "";
    try {
      const date = new Date(todayOriginalGeneratedAt);
      if (Number.isNaN(date.getTime())) return "";
      let hours = date.getHours();
      const minutes = String(date.getMinutes()).padStart(2, "0");
      const ampm = hours >= 12 ? "PM" : "AM";
      hours = hours % 12;
      hours = hours ? hours : 12;
      return `Generated at ${hours}:${minutes} ${ampm}`;
    } catch {
      return "";
    }
  }, [todayOriginalGeneratedAt]);

  // Handle body scroll locking and Escape key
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
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 md:p-6">
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="fixed inset-0 bg-black/40 dark:bg-black/60 backdrop-blur-sm"
            onClick={onClose}
            aria-hidden="true"
          />

          {/* Centered Modal / Bottom Sheet */}
          <motion.div
            ref={containerRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            aria-describedby={descriptionId}
            tabIndex={-1}
            initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 30, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 30, scale: 0.98 }}
            transition={{ type: "spring", damping: 25, stiffness: 220 }}
            className="relative w-full sm:max-w-xl md:max-w-2xl bg-background border-t sm:border border-border/80 shadow-[0_25px_50px_-12px_rgba(0,0,0,0.25)] flex flex-col rounded-t-[32px] sm:rounded-[28px] max-h-[85vh] sm:max-h-[85vh] md:max-h-[88vh] overflow-hidden outline-none"
          >
            {/* Mobile Drag Indicator Bar */}
            <div className="flex h-4 items-center justify-center shrink-0 sm:hidden" aria-hidden="true">
              <div className="h-1.5 w-12 rounded-full bg-muted-foreground/20" />
            </div>

            {/* Premium Header */}
            <div className="flex flex-col px-6 pt-4 pb-4 sm:px-8 sm:pt-6 sm:pb-5 border-b border-border/40 shrink-0 gap-4">
              <div className="flex items-center justify-between">
                <div className="flex flex-col">
                  <span id={descriptionId} className="text-[10px] font-mono font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1 select-none">
                    <Calendar className="h-3.5 w-3.5 inline text-primary/80" />
                    {formattedDate}
                  </span>
                  <h2 id={titleId} className="text-xl font-extrabold tracking-tight text-foreground mt-0.5">
                    Today&apos;s Schedule
                  </h2>
                </div>

                <div className="flex items-center gap-4">
                  {/* Optional progress indicator */}
                  <span className="text-[10px] font-mono bg-secondary px-3 py-1 rounded-full text-secondary-foreground font-bold select-none shadow-sm border border-border/10">
                    {completedCount} / {totalCount} Done
                  </span>

                  {/* Close Button */}
                  <button
                    onClick={onClose}
                    className="p-1.5 rounded-full hover:bg-secondary/60 text-muted-foreground hover:text-foreground transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
                    aria-label="Close schedule overlay"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>
              </div>

              {/* Segmented Control */}
              {isModified && (
                <div className="flex bg-muted/60 dark:bg-neutral-950/80 p-0.5 rounded-lg border border-border/20 w-full sm:max-w-xs relative self-start" id="schedule-segmented-control">
                  <button
                    onClick={() => setActiveTab('current')}
                    className="relative flex-1 text-center py-1.5 text-xs font-semibold rounded-[6px] transition-colors duration-150 cursor-pointer select-none outline-none focus-visible:ring-1 focus-visible:ring-ring/45 text-foreground"
                  >
                    {activeTab === 'current' && (
                      <motion.div
                        layoutId="active-segment-bg"
                        className="absolute inset-0 bg-background rounded-[5px] shadow-[0_1px_3px_rgba(0,0,0,0.08),0_1px_2px_rgba(0,0,0,0.04)] z-0"
                        transition={{ type: "spring", stiffness: 380, damping: 30 }}
                      />
                    )}
                    <span className="relative z-10 transition-colors duration-150 text-[11px] sm:text-xs">
                      Current Plan
                    </span>
                  </button>
                  <button
                    onClick={() => setActiveTab('original')}
                    className="relative flex-1 text-center py-1.5 text-xs font-semibold rounded-[6px] transition-colors duration-150 cursor-pointer select-none outline-none focus-visible:ring-1 focus-visible:ring-ring/45 text-foreground"
                  >
                    {activeTab === 'original' && (
                      <motion.div
                        layoutId="active-segment-bg"
                        className="absolute inset-0 bg-background rounded-[5px] shadow-[0_1px_3px_rgba(0,0,0,0.08),0_1px_2px_rgba(0,0,0,0.04)] z-0"
                        transition={{ type: "spring", stiffness: 380, damping: 30 }}
                      />
                    )}
                    <span className="relative z-10 transition-colors duration-150 text-[11px] sm:text-xs">
                      Original Plan
                    </span>
                  </button>
                </div>
              )}
            </div>

            {/* Scrollable Content Container */}
            <div className="flex-1 overflow-y-auto px-6 py-4 sm:px-8 sm:py-6 scrollbar-none">
              {activeTab === 'original' && (
                <div className="mb-4 p-3 bg-neutral-500/5 dark:bg-neutral-500/10 border border-border/40 rounded-xl flex items-center justify-between text-xs select-none animate-in fade-in slide-in-from-top-1 duration-200">
                  <div className="flex items-center gap-2">
                    <span className="flex h-2 w-2 rounded-full bg-amber-500 animate-pulse" />
                    <span className="font-semibold text-foreground">Original Morning Plan</span>
                    <span className="text-muted-foreground">•</span>
                    <span className="text-muted-foreground font-medium bg-neutral-500/10 dark:bg-neutral-500/25 px-1.5 py-0.5 rounded text-[10px]">Read-only</span>
                  </div>
                  {formattedGeneratedAt && (
                    <span className="text-muted-foreground font-mono text-[10px] sm:text-xs">
                      {formattedGeneratedAt}
                    </span>
                  )}
                </div>
              )}

              <TodaySchedule
                hideHeader={true}
                className="border-none shadow-none p-0 bg-transparent"
                itemsOverride={activeTab === 'original' ? (todayOriginalItems || undefined) : undefined}
              />
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
