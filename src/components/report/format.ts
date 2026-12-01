/**
 * 리포트 화면 표기. 시간 길이는 어디서나 "3시간 18분"(fmtHM), 시각은 "09:10".
 * (2026-12-01 원장 피드백: "3h 18m"과 "3시간 2분"이 섞여 헷갈림 → 한국어 하나로)
 */
import { fmtHM } from "@/domains/report/calc/corrections";

export { fmtHM };

/** "HH:MM:SS" → "HH:MM" (없으면 "-") */
export function fmtClock(t: string | null | undefined): string {
  return t ? t.slice(0, 5) : "-";
}

export const DOW = ["일", "월", "화", "수", "목", "금", "토"];

export function ymLabel(ym: string): string {
  return `${Number(ym.slice(0, 4))}년 ${Number(ym.slice(5, 7))}월`;
}
export function dowOf(date: string): number {
  return new Date(date + "T00:00:00").getDay();
}
export function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

/** 지난달 대비 변화 (대시보드 deltaHtml과 같은 규칙: 지난달 없음 / 0이면 — / ±%) */
export type Delta =
  | { kind: "none" }
  | { kind: "flat-zero" }
  | { kind: "change"; direction: "up" | "down" | "flat"; pct: number };

export function delta(cur: number, prev: number | null | undefined): Delta {
  if (prev == null) return { kind: "none" };
  if (prev === 0) return { kind: "flat-zero" };
  const diff = cur - prev;
  return {
    kind: "change",
    direction: diff > 0 ? "up" : diff < 0 ? "down" : "flat",
    pct: Math.abs(Math.round((diff / prev) * 100)),
  };
}

/**
 * 지난달 대비 문장. 줄어든 것도 경고색이 아니라 중립색으로 보여 준다(학생이 보는 화면 — 원장 결정 2026-12-01).
 * tone: up=늘어남(강조색) / neutral=줄어듦·같음·비교 없음
 */
export function deltaSentence(cur: number, prev: number | null | undefined): { text: string; tone: "up" | "neutral" } {
  if (prev == null) return { text: "지난달 기록 없음", tone: "neutral" };
  const diff = cur - prev;
  if (Math.abs(diff) < 60) return { text: "지난달과 비슷해요", tone: "neutral" };
  const d = delta(cur, prev);
  const pct = d.kind === "change" ? ` (${diff > 0 ? "▲" : "▼"}${d.pct}%)` : "";
  // "1시간 14분"이 줄 끝에서 갈라지지 않게 붙임 공백
  const amount = fmtHM(Math.abs(diff)).replace(/ /g, " ");
  return {
    text: `지난달보다 ${amount} ${diff > 0 ? "늘었어요" : "줄었어요"}${pct.replace(" ", " ")}`,
    tone: diff > 0 ? "up" : "neutral",
  };
}

/** "HH:MM:SS" → 06:00 기준 분 (새벽 5시 전은 +24h). 일자 타임라인용 */
export function minsFrom6(t: string | null): number | null {
  if (!t) return null;
  const [hh, mm] = t.split(":");
  let h = Number(hh);
  if (h < 5) h += 24;
  return h * 60 + Number(mm) - 6 * 60;
}
