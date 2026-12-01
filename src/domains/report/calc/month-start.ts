/**
 * 월초 겹침 정리 (홈페이지 규칙 — 대시보드에는 없다). 순수 함수.
 *
 * 한 달 치 이벤트 로그를 1일 0시부터 뽑으면, 전월 마지막 날 밤에 들어와 자정을 넘긴 기록
 * (새벽 강제퇴장 등)이 앞에 섞인다. 새벽 5시 전 기록은 전날로 잡히므로(bizdayOf) 이 조각이
 * 전월 데이터로 들어가 이미 저장된 전월을 통째로 덮어쓴다(2026-12-01 운영 10월 손상).
 *
 * 원장 결정(2026-12-01): 파일이 어느 달 1일 정오 전에 시작하면, 그 1일 정오 전 기록은 반영하지 않고
 * 정오 이후 기록부터 새 달로 반영한다. 정오에 공부 중이던 학생은 정오 입장으로 이어 센다
 * (그렇지 않으면 오전에 들어와 저녁에 나간 학생의 1일이 0분이 된다).
 * 세션 집계 형식은 그대로 둔다.
 */
import type { Row } from "../model";
import { BREAK_EVENTS, CLOSE_EVENTS, IN_EVENTS, isEventLog, parseTS } from "./ingest";

export const MONTH_START_CUTOFF_HOUR = 12;

export interface MonthStartTrim {
  rows: Row[];
  /** 잘라 낸 기준 시각 "YYYY-MM-DD HH:00" (자르지 않았으면 null) */
  cutoff: string | null;
  /** 반영하지 않은 기록 수 */
  dropped: number;
  /** 정오에 공부 중이어서 정오 입장으로 이어 센 학생 수 */
  carried: number;
}

const pad2 = (n: number) => (n < 10 ? "0" : "") + n;
const fmt = (d: Date) =>
  `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;

export function trimMonthStartCarryover(rows: Row[], cutoffHour = MONTH_START_CUTOFF_HOUR): MonthStartTrim {
  const none: MonthStartTrim = { rows, cutoff: null, dropped: 0, carried: 0 };
  if (!rows || rows.length < 2 || !isEventLog(rows)) return none;

  // buildFromEvents와 같은 열: 0 이름, 3 상태, 4 시간
  const parsed = rows
    .slice(1)
    .map((r) => ({ r, name: r && r[0] != null ? String(r[0]).trim() : "", t: r ? parseTS(r[4]) : null }))
    .filter((e): e is { r: Row; name: string; t: Date } => e.name !== "" && e.t !== null);
  if (!parsed.length) return none;

  const first = parsed.reduce((a, e) => (e.t < a ? e.t : a), parsed[0].t);
  if (first.getDate() !== 1 || first.getHours() >= cutoffHour) return none;

  const cutoff = new Date(first.getFullYear(), first.getMonth(), 1, cutoffHour, 0, 0);
  const dayStart = new Date(first.getFullYear(), first.getMonth(), 1, 5, 0, 0); // bizdayOf 경계

  // 1일 영업일(5시~정오) 기록으로 정오 시점에 공부 중인지
  const byName: Record<string, { r: Row; t: Date }[]> = {};
  parsed.forEach((e) => {
    if (e.t >= dayStart && e.t < cutoff) (byName[e.name] = byName[e.name] || []).push(e);
  });
  const carriedRows: Row[] = [];
  Object.keys(byName).forEach((name) => {
    const evs = byName[name].sort((a, b) => a.t.getTime() - b.t.getTime());
    let studying = false;
    evs.forEach((e) => {
      const st = String(e.r[3]);
      if (IN_EVENTS[st]) studying = true;
      else if (BREAK_EVENTS[st] || CLOSE_EVENTS[st]) studying = false;
    });
    if (studying) {
      const last = evs[evs.length - 1].r.slice();
      last[3] = "입장";
      last[4] = fmt(cutoff);
      carriedRows.push(last);
    }
  });

  const kept = parsed.filter((e) => e.t >= cutoff).map((e) => e.r);
  return {
    rows: [rows[0], ...carriedRows, ...kept],
    cutoff: fmt(cutoff).slice(0, 16),
    dropped: parsed.length - kept.length,
    carried: carriedRows.length,
  };
}
