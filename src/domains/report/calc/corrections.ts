/**
 * 퇴실 미체크(자동퇴장) 보정 계산 + 시간 표기. 순수 함수.
 * studycore-dashboard/web/corrections.js 이식 (localStorage 저장 부분은 제외 — 보정은 rpt_corrections에 저장)
 *
 * 원장이 붙여 넣은 입장·외출·재입장·퇴장 기록으로
 * 순공부 = (입장/재입장 → 외출/퇴장) 구간 합, 제외 = 전체 체류 - 순공부.
 */
import type { CorrectionEvent, ReportCorrection } from "../model";

/** 초 → "HH:MM:SS" (24시간 넘으면 다음 날로 접는다) */
export function clock(sec: number): string {
  const s0 = ((sec % 86400) + 86400) % 86400;
  const h = Math.floor(s0 / 3600);
  const m = Math.floor((s0 % 3600) / 60);
  const s = s0 % 60;
  return (h < 10 ? "0" + h : h) + ":" + (m < 10 ? "0" + m : m) + ":" + (s < 10 ? "0" + s : s);
}

/** 초 → "N시간 M분" / "N시간" / "M분" */
export function fmtHM(sec: number | null | undefined): string {
  const s0 = Math.max(0, Math.round(sec || 0));
  let h = Math.floor(s0 / 3600);
  let m = Math.round((s0 % 3600) / 60);
  if (m === 60) { h += 1; m = 0; }
  if (h > 0 && m > 0) return h + "시간 " + m + "분";
  if (h > 0) return h + "시간";
  return m + "분";
}

function classify(label: string): CorrectionEvent["type"] | "unknown" {
  if (/재입장/.test(label)) return "reentry";
  if (/입장/.test(label)) return "entry";
  if (/퇴장/.test(label)) return "exit"; // 강제퇴장 포함
  if (/외출|이동/.test(label)) return "out"; // 이동도 외출과 같은 '자리 비움'
  return "unknown";
}

export type ParseEventLogResult = ({ ok: true } & Required<ReportCorrection>) | { ok: false; error: string };

/** 붙여 넣은 텍스트 → 보정 계산 결과 */
export function parseEventLog(text: string): ParseEventLogResult {
  if (!text || !text.trim()) return { ok: false, error: "내용이 비어 있습니다." };
  const re = /(\d{1,2}):(\d{2}):(\d{2})/g;
  const matches: { sec: number; start: number; end: number; raw: string }[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    matches.push({
      sec: +m[1] * 3600 + +m[2] * 60 + +m[3],
      start: m.index,
      end: re.lastIndex,
      raw: m[0],
    });
  }
  if (matches.length < 2) return { ok: false, error: "시각(HH:MM:SS)이 2개 이상 필요합니다." };

  const raw: { type: CorrectionEvent["type"]; sec: number; label: string }[] = [];
  for (let i = 0; i < matches.length; i++) {
    const labelStart = i === 0 ? 0 : matches[i - 1].end;
    const label = text.slice(labelStart, matches[i].start);
    const type = classify(label);
    if (type === "unknown") {
      return {
        ok: false,
        error: "구분을 알 수 없는 항목: \"" + label.trim().slice(0, 20) + " " + matches[i].raw + "\"",
      };
    }
    raw.push({ type, sec: matches[i].sec, label: label.trim() });
  }

  // 자정 넘김 보정
  let prev = -1;
  raw.forEach((e) => {
    while (e.sec < prev) e.sec += 86400;
    prev = e.sec;
  });

  const first = raw[0];
  const last = raw[raw.length - 1];
  if (first.type !== "entry" && first.type !== "reentry")
    return { ok: false, error: "첫 항목은 '입장'이어야 합니다." };
  if (last.type !== "exit") return { ok: false, error: "마지막 항목은 '퇴장(강제퇴장)'이어야 합니다." };

  let net = 0;
  let outings = 0;
  let studying = false;
  let start: number | null = null;
  let entrySec: number | null = null;
  let exitSec: number | null = null;
  const events: CorrectionEvent[] = [];
  raw.forEach((e) => {
    events.push({ type: e.type, clock: clock(e.sec), sec: e.sec });
    if (e.type === "entry" || e.type === "reentry") {
      if (e.type === "entry" && entrySec === null) entrySec = e.sec;
      start = e.sec;
      studying = true;
    } else if (e.type === "out") {
      if (studying && start != null) net += e.sec - start;
      studying = false;
      outings++;
    } else if (e.type === "exit") {
      if (studying && start != null) net += e.sec - start;
      studying = false;
      exitSec = e.sec;
    }
  });
  if (entrySec == null || exitSec == null) return { ok: false, error: "입장/퇴장 시각을 찾지 못했습니다." };

  const total = (exitSec as number) - (entrySec as number);
  const excluded = total - net;
  if (net < 0 || excluded < 0 || total <= 0)
    return { ok: false, error: "시각 순서가 올바르지 않습니다 (구간 계산 음수)." };

  return {
    ok: true,
    netSec: net,
    totalSec: total,
    excludedSec: excluded,
    outings,
    firstIn: clock(entrySec as number),
    lastOut: clock(exitSec as number),
    events,
  };
}
