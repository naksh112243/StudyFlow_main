import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/**
 * Converts a 24-hour time string "HH:mm" to 12-hour AM/PM format "h:mm AM/PM".
 * e.g., "08:00" -> "8:00 AM", "13:45" -> "1:45 PM"
 */
export function formatTo12Hour(timeStr?: string | null): string {
  if (!timeStr) return "";
  const parts = timeStr.trim().split(":");
  if (parts.length < 2) return timeStr;
  let hours = parseInt(parts[0], 10);
  const minutes = parts[1];
  if (Number.isNaN(hours)) return timeStr;
  const ampm = hours >= 12 ? "PM" : "AM";
  hours = hours % 12;
  hours = hours ? hours : 12; // the hour '0' should be '12'
  return `${hours}:${minutes} ${ampm}`;
}

/**
 * Converts a 24-hour time range string "HH:mm - HH:mm" to 12-hour AM/PM format range "h:mm AM/PM - h:mm AM/PM".
 * e.g., "19:45 - 21:00" -> "7:45 PM - 9:00 PM"
 */
export function formatTimeRangeTo12Hour(rangeStr?: string | null): string {
  if (!rangeStr) return "";
  const parts = rangeStr.split("-");
  if (parts.length !== 2) return rangeStr;
  return `${formatTo12Hour(parts[0].trim())} - ${formatTo12Hour(parts[1].trim())}`;
}

/**
 * Formats an ISO timestamp or Date object into a beautiful local 12-hour timestamp.
 * e.g., "2026-07-18T09:05:00Z" -> "Jul 18, 2026, 9:05 AM"
 */
export function formatTimestampTo12Hour(isoStr: string | Date): string {
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return String(isoStr);
  const year = d.getFullYear();
  const month = d.toLocaleDateString("en-US", { month: "short" });
  const day = d.getDate();
  
  let hours = d.getHours();
  const minutes = String(d.getMinutes()).padStart(2, "0");
  const ampm = hours >= 12 ? "PM" : "AM";
  hours = hours % 12;
  hours = hours ? hours : 12;
  
  return `${month} ${day}, ${year} ${hours}:${minutes} ${ampm}`;
}


