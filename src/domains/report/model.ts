/**
 * 월간 학습 리포트 도메인 타입 (Phase 15)
 *
 * 데이터 구조는 studycore-dashboard(report.studycore.kr)와 같다.
 * 병행 기간 동안 두 앱이 같은 rpt_* 표를 쓰므로 구조를 바꾸지 않는다.
 */

/** 엑셀 셀 값 (sheet_to_json({ header: 1, raw: true }) 결과) */
export type Cell = string | number | boolean | Date | null | undefined;
export type Row = Cell[];

/** 하루 안의 입·퇴장 구간 하나 */
export interface ReportSession {
  /** "HH:MM:SS". 원본 엑셀 값을 그대로 옮기므로 드물게 숫자일 수 있다 */
  in: string | null;
  out: string | null;
  totalSec: number;
  netSec: number;
  excludedSec: number;
  outings: number;
  reason: Cell;
  /** 퇴장 시각이 없어(자동퇴장 등) 잠정 계산한 구간 */
  provisional: boolean;
  seat: string | number | null;
}

/** 하루 집계. good* 는 잠정 구간을 뺀 값 (보정 시 기준) */
export interface ReportDay {
  netSec: number;
  totalSec: number;
  excludedSec: number;
  outings: number;
  goodNetSec: number;
  goodTotalSec: number;
  goodExcludedSec: number;
  goodOutings: number;
  firstIn: string | null;
  lastOut: string | null;
  attended: true;
  noCheckout: boolean;
  sessions: ReportSession[];
}

export interface ReportMonth {
  className: string;
  openDays: number;
  days: Record<string, ReportDay>;
}

/** 명부 엑셀에서 붙는 프로필. 연락처는 원장 전용 (학생·학부모 화면에 내보내지 않음) */
export interface RosterProfile {
  status: string | null;
  gender: string | null;
  birth: string | null;
  grade: string | null;
  school: string | null;
  addr1: string | null;
  addr2: string | null;
  enrolledAt: string | null;
  leftAt: string | null;
  phoneStudent: string | null;
  phoneGuardian: string | null;
}

export interface ReportStudent {
  /** 이름, 같은 달 동명이인이면 "이름#좌석" */
  key: string;
  name: string;
  seat: string | number | null;
  months: Record<string, ReportMonth>;
  phoneLast4?: string;
  /** 대시보드 로그인용 전화 뒷4 (학생·보호자) */
  loginPhones?: string[];
  phoneFromRoster?: boolean;
  rosterSeat?: number | null;
  profile?: RosterProfile | null;
}

export interface ClassAverage {
  studentCount: number;
  totalNetSec: number;
  attendanceDays: number;
  dailyAvgSec: number;
  weekdayAvgSec: number;
  weekendAvgSec: number;
  top20Count: number;
  top20TotalNetSec: number;
  top20DailyAvgSec: number;
}

export interface ReportDataset {
  months: string[];
  /** 월 → 개원일 목록("YYYY-MM-DD") */
  openDays: Record<string, string[]>;
  classAverages: Record<string, ClassAverage>;
  students: ReportStudent[];
}

/** 자동퇴장 보정값 (원장이 입·외출 기록으로 다시 계산한 하루) */
export interface ReportCorrection {
  netSec: number;
  totalSec: number;
  excludedSec: number;
  outings: number;
  firstIn: string | null;
  lastOut: string | null;
  events?: CorrectionEvent[];
}

export interface CorrectionEvent {
  type: "entry" | "reentry" | "exit" | "out";
  clock: string;
  sec: number;
}

export type GetCorrection = (studentKey: string, date: string) => ReportCorrection | null;

/** 화면용 하루 (보정 반영 후) */
export interface ComputedDay {
  netSec: number;
  totalSec: number;
  excludedSec: number;
  outings: number;
  firstIn: string | null;
  lastOut: string | null;
  attended: true;
  noCheckout: boolean;
  corrected: boolean;
  provisional: boolean;
  correction?: ReportCorrection;
  sessions: ReportSession[];
}

export interface ComputedMonth {
  totalNetSec: number;
  attendanceDays: number;
  recognizedDays: number;
  provisionalDays: number;
  provisionalNetSec: number;
  correctedDays: number;
  openDays: number;
  dailyAvgSec: number;
  weekdayAvgSec: number;
  weekendAvgSec: number;
  maxDay: { date: string; netSec: number } | null;
  className: string;
  days: Record<string, ComputedDay>;
}

export type BuildResult =
  | {
      ok: true;
      dataset: ReportDataset;
      summary: { months: string[]; rowCount: number; studentCount: number; autoCount: number };
    }
  | { ok: false; error: string };

/** 학생·학부모·원장 리포트 화면이 받는 데이터 (rpt_get_report·rpt_get_my_report와 같은 모양) */
export interface ReportViewData {
  student: {
    key: string;
    name: string;
    seat: string | number | null;
    profile: { grade: string | null; school: string | null; status: string | null; enrolledAt: string | null } | null;
    months: Record<string, ReportMonth>;
  };
  /** 데이터가 있는 전체 월 (오름차순) */
  months: string[];
  openDays: Record<string, string[]>;
  classAverages: Record<string, ClassAverage>;
  /** 날짜("YYYY-MM-DD") → 보정 (이 학생 것만) */
  corrections: Record<string, ReportCorrection>;
}

// ── 개인 링크·알림톡 발송 (Phase 15 단계 4) ────────────────────────────────

export type ReportAudience = "guardian" | "student";
export type ReportSendStatus = "pending" | "sent" | "failed";

/** 원장 발송 화면의 한 줄 (report_sends + 링크 상태) */
export interface ReportSendRecord {
  id: string;
  studentKey: string;
  month: string;
  audience: ReportAudience;
  status: ReportSendStatus;
  sentVia: "alimtalk" | "sms" | null;
  error: string | null;
  attempts: number;
  sentAt: string | null;
  updatedAt: string;
  linkId: string | null;
  link: { revokedAt: string | null; expiresAt: string; openCount: number; lastOpenedAt: string | null } | null;
}

/** 서버가 만들어 Edge Function(notify-report)에 넘기는 발송 한 건 */
export interface ReportSendJob {
  /** report_sends 줄. 시험 발송은 없음(발송 기록·중복 방지에 넣지 않는다) */
  sendId?: string;
  to: string;
  recipientName: string;
  audience: ReportAudience;
  /** 알림톡 템플릿 변수 (월·학생이름·순공부시간·지난달대비·출석일·만료일·토큰) */
  variables: Record<string, string>;
  /** 알림톡 실패 시 LMS 본문 (링크 포함) */
  fallbackText: string;
  /** 발송 기록용 본문 (링크 토큰 제외) */
  logText: string;
}

/** 계정 연결 후보 (원장 화면) */
export interface ReportLinkCandidate {
  key: string;
  name: string;
  seat: string | number | null;
  grade: string | null;
  school: string | null;
  status: string | null;
  /** 명부 학생 번호 끝 4자리 (계정 번호와 대조용) */
  phoneLast4: string | null;
  /** 다른 계정에 이미 연결돼 있으면 그 계정 id */
  linkedProfileId: string | null;
  /** phone: 학생 휴대폰 번호 일치 / name: 이름 일치 / manual: 원장이 명부에서 직접 찾음 */
  match: "phone" | "name" | "manual";
}

/** 일괄 연결 화면의 홈페이지 계정 (활성 재원생) */
export interface LinkBoardAccount {
  id: string;
  name: string;
  phoneLast4: string | null;
  school: string | null;
  grade: number | null;
}

export interface LinkBoard {
  /** 아직 연결 안 된 계정 + 후보(번호 일치 → 이름 일치, 다른 계정에 연결된 학생 제외) */
  unlinked: { account: LinkBoardAccount; candidates: ReportLinkCandidate[] }[];
  /** 연결된 계정 ↔ 명부 학생 */
  linked: { account: LinkBoardAccount; student: ReportLinkCandidate }[];
  /** 아무 계정에도 연결 안 된 명부 학생 (직접 찾기용) */
  freeStudents: ReportLinkCandidate[];
}
