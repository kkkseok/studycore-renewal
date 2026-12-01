/** 리포트 화면 표기 (대시보드 app.js의 표기와 같게) */
export { fmtHM } from "@/domains/report/calc/corrections";

/** 달력 칸용 짧은 표기: "5h 11m" / "11m" */
export function fmtShort(sec: number | null | undefined): string {
  const s = sec || 0;
  let h = Math.floor(s / 3600);
  let m = Math.round((s % 3600) / 60);
  if (m === 60) { h += 1; m = 0; }
  if (h > 0 && m > 0) return `${h}h ${m}m`;
  if (h > 0) return `${h}h`;
  return `${m}m`;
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

/** "HH:MM:SS" → 06:00 기준 분 (새벽 5시 전은 +24h). 일자 타임라인용 */
export function minsFrom6(t: string | null): number | null {
  if (!t) return null;
  const [hh, mm] = t.split(":");
  let h = Number(hh);
  if (h < 5) h += 24;
  return h * 60 + Number(mm) - 6 * 60;
}
