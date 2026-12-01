/**
 * 학생 명부 엑셀 → 연락처·프로필, 데이터셋에 적용. 순수 함수.
 * studycore-dashboard/web/roster.js 이식 — 결과가 같아야 한다(scripts/report-parity 검증).
 *
 * 명부 컬럼(앞 13열): 이름·연락처·보호자 연락처·상태·좌석·성별·생년월일·학년·학교·주소1·주소2·등록일·퇴원일
 * 출결 데이터와는 이름(동명이인은 좌석)으로 맞추고, 출결 없는 명부 학생은 새로 추가(months: {}).
 */
import type { Cell, ReportDataset, ReportStudent, RosterProfile, Row } from "../model";

export const ROSTER_HEADERS = [
  "이름", "연락처", "보호자 연락처", "상태", "좌석", "성별",
  "생년월일", "학년", "학교", "주소1", "주소2", "등록일", "퇴원일",
];

export interface RosterRecord {
  name: string;
  seat: number | null;
  phoneStudent: string | null;
  phoneGuardian: string | null;
  loginPhones: string[];
  profile: RosterProfile;
}

export type RosterBuildResult =
  | {
      ok: true;
      roster: RosterRecord[];
      summary: {
        count: number;
        withStudent: number;
        withGuardian: number;
        noPhone: number;
        statusCount: Record<string, number>;
      };
    }
  | { ok: false; error: string };

function norm(s: Cell): string {
  return (s == null ? "" : String(s)).replace(/\s+/g, "");
}
function clean(v: Cell): string {
  if (v === null || v === undefined) return "";
  const s = String(v).trim();
  return s === "-" || s === "" ? "" : s;
}
function toSeat(v: Cell): number | null {
  if (v === null || v === undefined || v === "-" || v === "") return null;
  const n = parseInt(String(v), 10);
  return isNaN(n) ? null : n;
}
/** 전화번호의 끝 4자리(숫자만). 4자리 미만이면 null */
export function last4(phone: Cell): string | null {
  if (phone == null) return null;
  const digits = String(phone).replace(/\D/g, "");
  if (digits.length < 4) return null;
  return digits.slice(-4);
}

/**
 * 헤더 검증: 13열 전부가 명부 양식과 같아야 한다.
 * 대시보드는 앞 3열만 봤다 — 그래서 열 순서가 다른 명부가 들어가 학년 칸에 학교, 학교 칸에 날짜가
 * 저장된 적이 있다(2026-12-01 확인). 열 위치로 값을 읽으므로 전부 확인한다.
 */
export function validateRosterHeader(rows: Row[]): { ok: true } | { ok: false; error: string } {
  if (!rows || rows.length < 2) return { ok: false, error: "데이터 행이 없습니다." };
  const h = rows[0] || [];
  for (let i = 0; i < ROSTER_HEADERS.length; i++) {
    if (norm(h[i]) !== norm(ROSTER_HEADERS[i])) {
      return {
        ok: false,
        error:
          "컬럼이 명부 양식과 다릅니다. " + (i + 1) + "번째 열이 \"" + ROSTER_HEADERS[i] +
          "\" 여야 하는데 \"" + (h[i] || "") + "\" 입니다.",
      };
    }
  }
  return { ok: true };
}

/** 행 배열(헤더 포함) → 명부 레코드 목록 */
export function buildRosterFromRows(rows: Row[]): RosterBuildResult {
  const v = validateRosterHeader(rows);
  if (!v.ok) return v;

  const roster: RosterRecord[] = rows
    .slice(1)
    .filter((r) => r && clean(r[0]) !== "")
    .map((r) => {
      const name = String(r[0]).trim();
      const phoneStudent = clean(r[1]) || null;
      const phoneGuardian = clean(r[2]) || null;
      const l4s: string[] = [];
      [phoneStudent, phoneGuardian].forEach((p) => {
        const l = last4(p);
        if (l && l4s.indexOf(l) === -1) l4s.push(l);
      });
      return {
        name,
        seat: toSeat(r[4]),
        phoneStudent,
        phoneGuardian,
        loginPhones: l4s,
        profile: {
          status: clean(r[3]) || null,
          gender: clean(r[5]) || null,
          birth: clean(r[6]) || null,
          grade: clean(r[7]) || null,
          school: clean(r[8]) || null,
          addr1: clean(r[9]) || null,
          addr2: clean(r[10]) || null,
          enrolledAt: clean(r[11]) || null,
          leftAt: clean(r[12]) || null,
          // 원장 참고용 연락처 (학생·학부모 화면에는 내보내지 않음)
          phoneStudent,
          phoneGuardian,
        },
      };
    });

  if (!roster.length) return { ok: false, error: "유효한 학생 행이 없습니다." };

  const statusCount: Record<string, number> = {};
  let withStudent = 0;
  let withGuardian = 0;
  let noPhone = 0;
  roster.forEach((s) => {
    const st = s.profile.status || "(미지정)";
    statusCount[st] = (statusCount[st] || 0) + 1;
    if (s.phoneStudent) withStudent++;
    if (s.phoneGuardian) withGuardian++;
    if (!s.loginPhones.length) noPhone++;
  });

  return {
    ok: true,
    roster,
    summary: { count: roster.length, withStudent, withGuardian, noPhone, statusCount },
  };
}

/** 한 학생 객체에 명부 레코드를 붙인다 (전화·프로필) */
export function applyRosterRecord(student: ReportStudent, rec: RosterRecord): void {
  // 좌석: 출결 기준 좌석을 우선 보존(월별 변동 가능), 없으면 명부 좌석. 명부 좌석은 따로 보관
  if (student.seat == null && rec.seat != null) student.seat = rec.seat;
  student.rosterSeat = rec.seat;
  student.loginPhones = rec.loginPhones.slice();
  if (rec.loginPhones.length) {
    student.phoneLast4 = rec.loginPhones[0];
    student.phoneFromRoster = true; // assignPhones가 덮어쓰지 않도록
  }
  student.profile = rec.profile;
}

/**
 * 데이터셋에 명부 적용. dataset을 바꾼다.
 * 매칭: 이름 유일 → 그 학생 / 동명이인 → 좌석 일치 / 없음 → 명부 전용 학생 추가(months: {})
 */
export function applyRosterToDataset(
  dataset: ReportDataset | null,
  roster: RosterRecord[]
): {
  dataset: ReportDataset;
  report: { matched: number; rosterOnly: number; total: number; unmatchedAttendance: number };
} {
  const ds: ReportDataset = dataset || { months: [], openDays: {}, classAverages: {}, students: [] };
  ds.students = ds.students || [];

  const byName: Record<string, ReportStudent[]> = {};
  ds.students.forEach((s) => { (byName[s.name] = byName[s.name] || []).push(s); });

  let matched = 0;
  let rosterOnly = 0;
  const touched: Record<string, 1> = {};
  roster.forEach((rec) => {
    const cands = byName[rec.name] || [];
    let target: ReportStudent | null = null;
    if (cands.length === 1) target = cands[0];
    else if (cands.length > 1) {
      target =
        cands.filter((s) => s.seat != null && rec.seat != null && +s.seat === +rec.seat)[0] || null;
    }

    if (target) {
      applyRosterRecord(target, rec);
      touched[target.key || target.name] = 1;
      matched++;
    } else {
      const key = cands.length ? rec.name + "#" + (rec.seat == null ? "?" : rec.seat) : rec.name;
      const ns: ReportStudent = { key, name: rec.name, seat: rec.seat, months: {} };
      applyRosterRecord(ns, rec);
      ds.students.push(ns);
      (byName[rec.name] = byName[rec.name] || []).push(ns);
      rosterOnly++;
    }
  });

  const unmatched = ds.students.filter(
    (s) => !touched[s.key || s.name] && !s.phoneFromRoster && s.months && Object.keys(s.months).length > 0
  ).length;

  return {
    dataset: ds,
    report: { matched, rosterOnly, total: roster.length, unmatchedAttendance: unmatched },
  };
}
