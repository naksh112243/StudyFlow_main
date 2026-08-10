"use client";

import * as React from "react";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { useEngineStore } from "@/store/engine-store";
import { ScheduleItem, timeToMinutes, FreeTimePolicy, isBreakBlock, isFreeTimeBlock } from "@/lib/engine";
import { Check, Moon, Coffee, Calendar } from "lucide-react";

interface TodayScheduleProps {
  className?: string;
  hideHeader?: boolean;
  itemsOverride?: ScheduleItem[];
}

type ScheduleRowStatus = "completed" | "current" | "skipped" | "break" | "freetime" | "sleep" | "upcoming";

// Helper to get current time in "HH:mm" format (defined outside to preserve stable reference)
function getCurrentTimeStr(): string {
  const date = new Date();
  return `${date.getHours().toString().padStart(2, "0")}:${date.getMinutes().toString().padStart(2, "0")}`;
}

// Convert "HH:mm" to "H:mm AM/PM" (12-hour format)
function formatTo12Hour(timeStr?: string | null): string {
  if (!timeStr) return "";
  const parts = timeStr.trim().split(":");
  if (parts.length < 2) return timeStr;
  let hours = parseInt(parts[0], 10);
  const minutes = parts[1];
  const ampm = hours >= 12 ? "PM" : "AM";
  hours = hours % 12;
  hours = hours ? hours : 12; // the hour '0' should be '12'
  return `${hours}:${minutes} ${ampm}`;
}

const TimelineMarker = React.memo(function TimelineMarker({
  status,
  isCurrent,
}: {
  status: ScheduleRowStatus;
  isCurrent: boolean;
}) {
  if (isCurrent) {
    return (
      <div className="w-5 h-5 rounded-full border-2 border-primary bg-background flex items-center justify-center relative shadow-sm shrink-0">
        <div className="w-2.5 h-2.5 rounded-full bg-primary" />
      </div>
    );
  }

  switch (status) {
    case "completed":
      return (
        <div className="w-4 h-4 rounded-full bg-emerald-500/10 border border-emerald-500/40 flex items-center justify-center shrink-0">
          <Check className="h-2.5 w-2.5 text-emerald-600 dark:text-emerald-400" />
        </div>
      );
    case "skipped":
      return (
        <div className="w-4 h-4 rounded-full bg-muted border border-border flex items-center justify-center shrink-0">
          <div className="w-1.5 h-1.5 rounded-full bg-muted-foreground/40" />
        </div>
      );
    case "break":
      return (
        <div className="w-4 h-4 rounded-full bg-amber-500/10 border border-amber-500/30 flex items-center justify-center shrink-0">
          <Coffee className="h-2.5 w-2.5 text-amber-600 dark:text-amber-400" />
        </div>
      );
    case "freetime":
      return (
        <div className="w-4 h-4 rounded-full bg-indigo-500/10 border border-indigo-500/30 flex items-center justify-center shrink-0">
          <div className="w-1.5 h-1.5 rounded-full bg-indigo-500/50" />
        </div>
      );
    case "sleep":
      return (
        <div className="w-4 h-4 rounded-full bg-blue-500/10 border border-blue-500/30 flex items-center justify-center shrink-0">
          <Moon className="h-2.5 w-2.5 text-blue-600 dark:text-blue-400" />
        </div>
      );
    case "upcoming":
    default:
      return (
        <div className="w-4 h-4 rounded-full bg-background border border-border flex items-center justify-center shrink-0">
          <div className="w-1.5 h-1.5 rounded-full bg-muted-foreground/30" />
        </div>
      );
  }
});

interface ScheduleRowProps {
  item: ScheduleItem & { isSleep?: boolean; isBreak?: boolean; isFreeTime?: boolean };
  index: number;
  isCurrent: boolean;
  isCompleted: boolean;
  isSkipped: boolean;
  displaySubject: string;
  isFirst: boolean;
  isLast: boolean;
}

const ScheduleRow = React.memo(function ScheduleRow({
  item,
  isCurrent,
  isCompleted,
  isSkipped,
  displaySubject,
  isFirst,
  isLast,
}: ScheduleRowProps) {
  // Determine status
  let status: ScheduleRowStatus;
  if (isCurrent) {
    status = "current";
  } else if (isCompleted) {
    status = "completed";
  } else if (isSkipped) {
    status = "skipped";
  } else if (isBreakBlock(item)) {
    status = "break";
  } else if (isFreeTimeBlock(item)) {
    status = "freetime";
  } else if ("isSleep" in item && item.isSleep) {
    status = "sleep";
  } else {
    status = "upcoming";
  }

  const durationText = item.durationMinutes ? `${item.durationMinutes}m` : "";

  return (
    <div
      role="listitem"
      tabIndex={0}
      data-current={isCurrent ? "true" : "false"}
      aria-label={`${item.startTime ?? ""} to ${item.endTime ?? ""}, ${displaySubject}. Status: ${status === "current" ? "Active now" : status}`}
      className="flex gap-6 min-h-[90px] relative outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-2xl"
    >
      {/* Visual Timeline Gutter */}
      <div className="flex flex-col items-center shrink-0 w-6 relative">
        <div 
          className="w-[1.5px] bg-border/40 absolute z-0" 
          style={{
            top: isFirst ? "30px" : "0px",
            bottom: isLast ? "calc(100% - 30px)" : "0px",
            left: "11.25px"
          }}
        />
        
        {/* Dot Marker with vertical offset for perfect centering */}
        <div className="mt-[18px] z-10 bg-background relative flex items-center justify-center w-6 h-6">
          <TimelineMarker status={status} isCurrent={isCurrent} />
        </div>
      </div>

      {/* Row Contents */}
      <div 
        className={cn(
          "flex-1 transition-all duration-200 rounded-2xl select-none outline-none flex flex-col justify-center",
          isCurrent 
            ? "bg-accent/40 dark:bg-accent/15 border border-primary/25 px-5 py-4 shadow-sm my-1" 
            : "py-3 px-1 hover:translate-x-0.5",
          isCompleted && !isCurrent ? "opacity-65" : "",
          isSkipped ? "opacity-35" : ""
        )}
      >
        {/* 1. Time (small, medium weight, 12-hour format) */}
        <span className={cn(
          "font-mono text-xs tracking-tight mb-1",
          isCurrent ? "text-primary/90 font-medium" : "text-muted-foreground/80 font-medium"
        )}>
          {formatTo12Hour(item.startTime)}
          {item.endTime && ` — ${formatTo12Hour(item.endTime)}`}
          {durationText && ` (${durationText})`}
        </span>

        {/* 2. Session Title (large, semibold) */}
        <h4 className={cn(
          "text-lg font-semibold tracking-tight leading-snug",
          isCurrent ? "text-foreground font-bold text-xl" : "text-foreground",
          isSkipped && "line-through text-muted-foreground/40",
          isCompleted && !isCurrent && "text-foreground/75"
        )}>
          {displaySubject}
        </h4>

        {/* 3. Supporting Information & Tags */}
        {!item.isBreak && !item.isFreeTime && !item.isSleep && (
          <div className="flex flex-wrap items-center gap-2 mt-1.5">
            {/* Priority Badge */}
            {item.priorityWeight !== undefined && item.priorityWeight !== 50 && (
              <span className={cn(
                "text-[10px] px-2 py-0.5 rounded-md font-medium tracking-wide",
                isCurrent 
                  ? "bg-primary/10 text-primary border border-primary/20" 
                  : "bg-secondary text-secondary-foreground border border-border/20"
              )}>
                {item.priorityWeight === 100 ? "⭐ Highest Priority" : item.priorityWeight === 75 ? "⭐ High Priority" : item.priorityWeight === 25 ? "Low Priority" : ""}
              </span>
            )}

            {/* Cognitive Load Badge */}
            {item.cognitiveLoad && item.cognitiveLoad !== 'medium' && (
              <span className={cn(
                "text-[10px] px-2 py-0.5 rounded-md font-semibold uppercase tracking-wider font-sans",
                item.cognitiveLoad === 'heavy' 
                  ? "bg-destructive/10 text-destructive border border-destructive/20" 
                  : "bg-sky-500/10 text-sky-600 dark:text-sky-400 border border-sky-500/20"
              )}>
                {item.cognitiveLoad} Load
              </span>
            )}

            {/* Status indicator text */}
            {isSkipped && (
              <span className="text-[10px] px-2 py-0.5 rounded-md bg-muted text-muted-foreground/60 border border-border/10 font-medium select-none">
                Skipped Session
              </span>
            )}
          </div>
        )}

        {/* Custom notes or sub-info for break/freetime */}
        {item.isBreak && (
          <span className="text-xs text-muted-foreground/70 mt-1 font-medium">
            Take a moment to disconnect and recharge.
          </span>
        )}
        {item.isSleep && (
          <span className="text-xs text-muted-foreground/70 mt-1 font-medium">
            Rest is critical for memory consolidation.
          </span>
        )}
      </div>
    </div>
  );
});

export function TodaySchedule({ className, hideHeader = false, itemsOverride }: TodayScheduleProps) {
  // Leverage stable state selections to minimize unnecessary re-renders.
  const storeItems = useEngineStore((state) => state.items);
  const items = itemsOverride ?? storeItems;
  const currentItem = useEngineStore((state) => state.currentItem);
  const sleepTime = useEngineStore((state) => state.settings.sleepTime);
  const wakeTime = useEngineStore((state) => state.settings.wakeTime);
  const appState = useEngineStore((state) => state.appState);

  const scrollContainerRef = React.useRef<HTMLDivElement>(null);
  const lastScrolledIdRef = React.useRef<string | null>(null);

  const nowStr = getCurrentTimeStr();
  const nowMinutes = timeToMinutes(nowStr);

  // Build list including virtual Sleep item at the end if configured
  const displayItems = React.useMemo(() => {
    const list = [...items];
    if (sleepTime) {
      const hasSleep = list.some(
        (item) => "isSleep" in item || ("subjectId" in item && item.subjectId === "Sleep")
      );
      if (!hasSleep && list.length > 0) {
        const sleepMinutes = timeToMinutes(sleepTime);
        const duration = Math.max(60, (1440 - sleepMinutes) + timeToMinutes(wakeTime || "06:00"));

        list.push({
          id: "sleep-virtual-id",
          subjectId: "Sleep",
          startTime: sleepTime,
          endTime: wakeTime || "06:00",
          durationMinutes: duration,
          status: "planned",
          isSleep: true,
        } as any);
      }
    }
    return list;
  }, [items, sleepTime, wakeTime]);

  // Smoothly scroll active item into view only on mount or when current item actually changes
  React.useEffect(() => {
    const currentId = currentItem?.id || "no-session";
    if (lastScrolledIdRef.current !== currentId) {
      lastScrolledIdRef.current = currentId;
      if (scrollContainerRef.current) {
        const currentElement = scrollContainerRef.current.querySelector("[data-current='true']");
        if (currentElement) {
          currentElement.scrollIntoView({ behavior: "smooth", block: "nearest" });
        }
      }
    }
  }, [currentItem?.id]); // Only currentItem.id changes trigger auto-scroll

  const completedCount = React.useMemo(() => {
    return items.filter((i) => "status" in i && i.status === "completed").length;
  }, [items]);

  const totalCount = React.useMemo(() => {
    return items.filter((i) => "status" in i).length;
  }, [items]);

  if (displayItems.length === 0) {
    return (
      <Card className={cn("p-6 text-center border border-border shadow-sm", className)} id="today-schedule-empty">
        <Calendar className="mx-auto h-8 w-8 text-muted-foreground/60 mb-2" />
        <h4 className="text-sm font-semibold text-muted-foreground">Today&apos;s Schedule</h4>
        <p className="text-xs text-muted-foreground/80 mt-1">No sessions scheduled today</p>
      </Card>
    );
  }

  return (
    <Card className={cn("p-6 border border-border bg-card shadow-sm flex flex-col relative overflow-hidden", className)} id="today-schedule-card">
      {/* Sticky Header with beautiful spacing */}
      {!hideHeader && (
        <div className="flex items-center justify-between pb-3 border-b border-border/40 mb-4 bg-card z-10">
          <h3 className="text-xs font-bold uppercase tracking-widest text-muted-foreground">
            Today&apos;s Schedule
          </h3>
          <span className="text-[10px] font-mono bg-secondary px-2 py-0.5 rounded-full text-secondary-foreground font-semibold">
            {completedCount} / {totalCount} Done
          </span>
        </div>
      )}

      {/* Rows scrollable area with responsive, natural height bounds */}
      <div 
        ref={scrollContainerRef}
        className={cn(
          "pr-1 scroll-smooth scrollbar-none outline-none focus-visible:ring-1 focus-visible:ring-ring/45 rounded-xl",
          hideHeader ? "space-y-1" : "space-y-2 max-h-[30vh] sm:max-h-[35vh] md:max-h-[360px] lg:max-h-[420px] overflow-y-auto"
        )}
        role="list"
        tabIndex={0}
        aria-label="Today's Schedule timeline"
      >
        {displayItems.map((item, index) => {
          const isBreak = isBreakBlock(item);
          const isFreeTime = isFreeTimeBlock(item);
          const isSleep = "isSleep" in item;

          // Determine if current
          let isCurrent = false;
          if (currentItem) {
            isCurrent = item.id === currentItem.id;
          } else if (isSleep) {
            isCurrent = appState === "completed" || nowMinutes >= timeToMinutes(sleepTime);
          }

          // Determine if completed/past
          let isCompleted = false;
          if ("status" in item && item.status === "completed") {
            isCompleted = true;
          } else if ("status" in item && item.status === "skipped") {
            isCompleted = false;
          } else if ((isBreak || isFreeTime) && item.endTime) {
            isCompleted = nowMinutes >= timeToMinutes(item.endTime);
          }

          const isSkipped = "status" in item && item.status === "skipped";

          // Set display subject
          let displaySubject = "Unknown";
          if (isBreak) displaySubject = "Break";
          else if (isFreeTime) {
            const suggestion = FreeTimePolicy.getSuggestionForFreeTime(item.durationMinutes);
            displaySubject = `Free Time (Suggest: ${suggestion})`;
          }
          else if (isSleep) displaySubject = "Sleep";
          else if (item.subjectId) displaySubject = item.subjectId;

          return (
            <ScheduleRow
              key={item.id || `${item.startTime}-${index}`}
              item={item as any}
              index={index}
              isCurrent={isCurrent}
              isCompleted={isCompleted}
              isSkipped={isSkipped}
              displaySubject={displaySubject}
              isFirst={index === 0}
              isLast={index === displayItems.length - 1}
            />
          );
        })}
      </div>
    </Card>
  );
}
