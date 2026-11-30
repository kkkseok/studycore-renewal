import type { BadgeVariant } from "@/components/common";
import type { Consultation } from "@/domains/consultation/model";
import {
  OUTCOME_LABELS,
  PROGRAM_LABELS,
} from "@/domains/consultation/model";

export const STATUS_LABELS: Record<Consultation["status"], string> = {
  new: "신규",
  contacted: "연락함",
  done: "종료",
};

export const STATUS_BADGE_VARIANT: Record<Consultation["status"], BadgeVariant> = {
  new: "warning",
  contacted: "info",
  done: "neutral",
};

/** 이름이 없는 단순 문의의 표시 이름 */
export function displayName(name: string | null): string {
  return name?.trim() || "이름 미상";
}

/** 프로그램 + 시즌 연도 (예: "윈터 2027") */
export function programLabel(
  program: Consultation["program"],
  seasonYear: number | null
): string {
  if (!program) return "미확인";
  const label = PROGRAM_LABELS[program];
  return seasonYear ? `${label} ${seasonYear}` : label;
}

/** 목록·이력에 쓰는 상태 한 단어 (종료면 결과) */
export function stateLabel(
  status: Consultation["status"],
  outcome: Consultation["outcome"]
): string {
  if (status === "done") return outcome ? OUTCOME_LABELS[outcome] : "종료";
  return STATUS_LABELS[status];
}

/** YYYY-MM-DD에 일수를 더한 날짜 */
export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + days));
  return t.toISOString().slice(0, 10);
}

/** 두 YYYY-MM-DD 사이의 일수 (to - from) */
export function diffDays(from: string, to: string): number {
  const toUtc = (s: string) => {
    const [y, m, d] = s.split("-").map(Number);
    return Date.UTC(y, m - 1, d);
  };
  return Math.round((toUtc(to) - toUtc(from)) / 86_400_000);
}

/** 시각(ISO) → KST 날짜 YYYY-MM-DD */
export function toKSTDate(iso: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(
    new Date(iso)
  );
}

/** 시각(ISO) → "11/30 14:20" (KST) */
export function formatLogTime(iso: string): string {
  const parts = new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul",
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    // h23: 자정을 "24:15"가 아니라 "00:15"로
    hourCycle: "h23",
  }).formatToParts(new Date(iso));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("month")}/${get("day")} ${get("hour")}:${get("minute")}`;
}

/** YYYY-MM-DD → "11/30" */
export function shortDate(date: string): string {
  const [, m, d] = date.split("-").map(Number);
  return `${m}/${d}`;
}
