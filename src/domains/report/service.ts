/**
 * 월간 학습 리포트 서비스 (Phase 15)
 * 집계 규칙은 calc/*(대시보드 이식본)에 있고, 여기서는 조회와 조합만 한다.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import * as reportRepo from "./repository";
import * as userService from "@/domains/user/service";
import { computeClassAverages, computeMonth } from "./calc/aggregate";
import { assignPhones, mergeDatasets } from "./calc/ingest";
import { applyRosterToDataset, type RosterRecord } from "./calc/roster";
import { fmtHM, parseEventLog } from "./calc/corrections";
import { AUDIT_ACTIONS, AUDIT_RESOURCES, createAuditLog, type AuditAction } from "@/lib/audit";
import { logger } from "@/lib/logger";
import type {
  ClassAverage,
  ComputedMonth,
  GetCorrection,
  LinkBoard,
  LinkBoardAccount,
  ReportAudience,
  ReportCorrection,
  ReportDataset,
  ReportLinkCandidate,
  ReportSendJob,
  ReportSendRecord,
  ReportStudent,
  ReportViewData,
} from "./model";

export type ReportActionResult = { success: true } | { success: false; error: string };

const errorText = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);

/** 감사 로그 (실패해도 본 작업을 막지 않음). 학생 이름은 남기지 않고 개수·월·날짜만 */
async function audit(
  supabase: SupabaseClient,
  action: AuditAction,
  changes?: Record<string, unknown>,
  resourceId?: string
): Promise<void> {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;
  void createAuditLog(supabase, {
    actorId: user.id,
    action,
    resourceType: AUDIT_RESOURCES.REPORT,
    resourceId,
    changes,
  });
}

/**
 * 출결 엑셀 반영: 저장된 데이터 + 새 월 병합 → 반 평균 재계산 → 저장.
 * 병합 기준은 화면이 들고 있던 데이터가 아니라 저장 직전에 DB에서 다시 읽은 데이터다.
 * 화면 데이터로 병합하면, 다른 카드가 방금 저장한 내용을 지운다(2026-12-01: 출결 저장 4초 뒤
 * 명부를 반영해 11월 출결이 사라짐). 병행 중인 대시보드에서 바꾼 내용도 같은 이유로 지켜진다.
 */
export async function applyAttendanceUpload(
  supabase: SupabaseClient,
  incoming: ReportDataset
): Promise<ReportActionResult> {
  try {
    const { dataset: current, corrections } = await loadReportDataset(supabase);
    const merged = mergeDatasets(current, structuredClone(incoming));
    merged.classAverages = computeClassAverages(merged, correctionGetter(corrections));
    await reportRepo.saveReportDataset(supabase, merged);
    void audit(supabase, AUDIT_ACTIONS.REPORT_ATTENDANCE_UPLOAD, {
      months: incoming.months,
      students: incoming.students.length,
    });
    return { success: true };
  } catch (e) {
    return { success: false, error: errorText(e, "출결 데이터를 저장하지 못했습니다.") };
  }
}

/**
 * 명부 엑셀 반영: 연락처·프로필 갱신 → 데모 번호 보충(대시보드 로그인 호환) → 반 평균 재계산 → 저장.
 * 대시보드는 명부 반영 때 반 평균을 다시 계산하지 않았다 — 여기서는 저장 데이터와 맞도록 다시 계산한다.
 * 출결 반영과 같은 이유로 저장 직전에 DB에서 다시 읽은 데이터에 적용한다.
 */
export async function applyRosterUpload(
  supabase: SupabaseClient,
  roster: RosterRecord[]
): Promise<ReportActionResult> {
  try {
    const { dataset: current, corrections } = await loadReportDataset(supabase);
    // 생년월일·주소는 어느 화면에도 쓰지 않으므로 저장하지 않는다(2026-12-01 원장 결정, 개인정보 최소 수집).
    // 명부 엑셀 양식(13열)은 그대로 받고 이 값만 버린다. calc/roster.ts는 대시보드와 같게 둔다(동일성 검증).
    const minimized = roster.map((r) => ({ ...r, profile: { ...r.profile, birth: null, addr1: null, addr2: null } }));
    const { dataset, report } = applyRosterToDataset(current, minimized);
    assignPhones(dataset.students);
    dataset.classAverages = computeClassAverages(dataset, correctionGetter(corrections));
    await reportRepo.saveReportDataset(supabase, dataset);
    void audit(supabase, AUDIT_ACTIONS.REPORT_ROSTER_UPLOAD, {
      total: report.total,
      matched: report.matched,
      rosterOnly: report.rosterOnly,
    });
    return { success: true };
  } catch (e) {
    return { success: false, error: errorText(e, "명부를 저장하지 못했습니다.") };
  }
}

/** 저장된 데이터·보정으로 반 평균을 다시 계산해 저장 (화면이 들고 있던 데이터는 쓰지 않는다) */
async function recomputeClassAverages(supabase: SupabaseClient): Promise<void> {
  const { dataset, corrections } = await loadReportDataset(supabase);
  await reportRepo.updateClassAverages(supabase, computeClassAverages(dataset, correctionGetter(corrections)));
}

/**
 * 자동퇴장 보정 저장. 붙여 넣은 기록을 여기서 다시 계산해 화면 계산과 저장값이 어긋나지 않게 한다.
 * 저장 후 반 평균도 다시 계산해 둔다.
 */
export async function saveCorrection(
  supabase: SupabaseClient,
  studentKey: string,
  date: string,
  text: string
): Promise<ReportActionResult & { correction?: ReportCorrection }> {
  const parsed = parseEventLog(text);
  if (!parsed.ok) return { success: false, error: parsed.error };
  const payload: ReportCorrection = {
    netSec: parsed.netSec,
    totalSec: parsed.totalSec,
    excludedSec: parsed.excludedSec,
    outings: parsed.outings,
    firstIn: parsed.firstIn,
    lastOut: parsed.lastOut,
    events: parsed.events,
  };
  try {
    await reportRepo.upsertCorrection(supabase, studentKey, date, payload);
    await recomputeClassAverages(supabase);
    void audit(supabase, AUDIT_ACTIONS.REPORT_CORRECTION_SAVE, { date, netSec: payload.netSec });
    return { success: true, correction: payload };
  } catch (e) {
    return { success: false, error: errorText(e, "보정을 저장하지 못했습니다.") };
  }
}

export async function removeCorrection(
  supabase: SupabaseClient,
  studentKey: string,
  date: string
): Promise<ReportActionResult> {
  try {
    await reportRepo.deleteCorrection(supabase, studentKey, date);
    await recomputeClassAverages(supabase);
    void audit(supabase, AUDIT_ACTIONS.REPORT_CORRECTION_DELETE, { date });
    return { success: true };
  } catch (e) {
    return { success: false, error: errorText(e, "보정을 삭제하지 못했습니다.") };
  }
}

/** 자동퇴장·미복귀로 퇴실 시각이 없는 날 (대시보드 "퇴실 미체크 확인" 목록과 같은 기준) */
export interface CheckoutFlag {
  key: string;
  name: string;
  seat: string | number | null;
  date: string;
  month: string;
  inTime: string | null;
  outTime: string | null;
  reason: string;
  provSec: number;
  corrected: boolean;
}

const AUTO_REASONS = new Set(["자동퇴장", "미복귀"]);

export function collectCheckoutFlags(
  dataset: ReportDataset,
  corrections: Record<string, ReportCorrection>,
  month: string | null
): CheckoutFlag[] {
  const flags: CheckoutFlag[] = [];
  dataset.students.forEach((s) => {
    Object.keys(s.months).forEach((ym) => {
      if (month && ym !== month) return;
      const days = s.months[ym].days;
      Object.keys(days).forEach((date) => {
        const auto = days[date].sessions.filter((x) => AUTO_REASONS.has(String(x.reason)));
        if (!auto.length) return;
        const key = s.key || s.name;
        flags.push({
          key,
          name: s.name,
          seat: s.seat,
          date,
          month: ym,
          inTime: auto[0].in,
          outTime: auto[0].out,
          reason: String(auto[0].reason),
          provSec: auto[0].netSec || 0,
          corrected: !!corrections[`${key}|${date}`],
        });
      });
    });
  });
  return flags;
}

/** 보정 맵 → computeMonth가 쓰는 조회 함수 */
export function correctionGetter(corrections: Record<string, ReportCorrection>): GetCorrection {
  return (studentKey, date) => corrections[`${studentKey}|${date}`] ?? null;
}

/** 원장 화면용 전체 데이터 (대시보드 loadAll과 같은 모양) */
export async function loadReportDataset(
  supabase: SupabaseClient
): Promise<{ dataset: ReportDataset; corrections: Record<string, ReportCorrection> }> {
  const [meta, students, corrections] = await Promise.all([
    reportRepo.getReportMeta(supabase),
    reportRepo.getReportStudents(supabase),
    reportRepo.getReportCorrections(supabase),
  ]);
  return {
    dataset: {
      months: meta.months,
      openDays: meta.openDays,
      classAverages: meta.classAverages,
      students,
    },
    corrections,
  };
}

/** "YYYY-MM"의 바로 앞 달 */
export function previousMonth(ym: string): string {
  const y = Number(ym.slice(0, 4));
  const m = Number(ym.slice(5, 7));
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
}

export interface MonthWithPrevious {
  month: string;
  current: ComputedMonth | null;
  previous: ComputedMonth | null;
  classAverage: ClassAverage | null;
}

/** 한 학생의 그 달 + 지난달 집계 (지난달 비교 화면용). 지난달 기록이 없으면 previous=null */
export function computeMonthWithPrevious(
  student: Pick<ReportStudent, "key" | "name" | "months">,
  month: string,
  dataset: Pick<ReportDataset, "openDays" | "classAverages">,
  getCorr: GetCorrection
): MonthWithPrevious {
  return {
    month,
    current: computeMonth(student, month, dataset, getCorr),
    previous: computeMonth(student, previousMonth(month), dataset, getCorr),
    classAverage: dataset.classAverages[month] ?? null,
  };
}

// ── 학생별 리포트·계정 연결 (Phase 15 단계 3) ───────────────────────────────

const digits = (v: string | null | undefined) => (v ?? "").replace(/\D/g, "");

/**
 * 리포트 화면 데이터 조립. 연락처·주소는 넣지 않는다.
 * uptoMonth가 있으면 그 달까지만 담는다(학부모 링크: 받은 달 이후 데이터는 보이지 않게).
 */
function toReportViewData(
  row: reportRepo.RptStudentRow,
  meta: reportRepo.ReportMeta,
  corrections: Record<string, ReportCorrection>,
  uptoMonth?: string
): ReportViewData {
  const within = (ym: string) => !uptoMonth || ym <= uptoMonth;
  const pick = <T,>(obj: Record<string, T>) =>
    Object.fromEntries(Object.entries(obj).filter(([ym]) => within(ym))) as Record<string, T>;
  return {
    student: {
      key: row.key,
      name: row.name,
      seat: row.seat,
      profile: row.profile
        ? {
            grade: row.profile.grade,
            school: row.profile.school,
            status: row.profile.status,
            enrolledAt: row.profile.enrolledAt,
          }
        : null,
      months: pick(row.data?.months ?? {}),
    },
    months: meta.months.filter(within),
    openDays: pick(meta.openDays),
    classAverages: pick(meta.classAverages),
    corrections: uptoMonth
      ? Object.fromEntries(Object.entries(corrections).filter(([date]) => within(date.slice(0, 7))))
      : corrections,
  };
}

/** 원장 화면: 계정에 연결된 학생의 리포트 데이터. 연결 전이면 null */
export async function getMemberReport(
  supabase: SupabaseClient,
  profileId: string
): Promise<ReportViewData | null> {
  const row = await reportRepo.getReportStudentByProfileId(supabase, profileId);
  if (!row) return null;
  const [meta, corrections] = await Promise.all([
    reportRepo.getReportMeta(supabase),
    reportRepo.getCorrectionsByStudent(supabase, row.key),
  ]);
  return toReportViewData(row, meta, corrections);
}

/**
 * 계정 연결 후보: 학생 휴대폰 번호가 같은 리포트 학생 → 이름이 같은 리포트 학생 순.
 * 자동으로 연결하지 않는다(동명이인·번호 변경 가능) — 원장이 확인해서 고른다.
 */
export async function getLinkCandidates(
  supabase: SupabaseClient,
  member: { id: string; name: string; phone: string | null }
): Promise<ReportLinkCandidate[]> {
  const rows = await reportRepo.getReportLinkRows(supabase);
  return matchCandidates(rows, member);
}

const last4Of = (v: string | null | undefined) => {
  const d = digits(v);
  return d.length >= 4 ? d.slice(-4) : null;
};

function toCandidate(r: reportRepo.RptLinkRow, match: ReportLinkCandidate["match"]): ReportLinkCandidate {
  return {
    key: r.key,
    name: r.name,
    seat: r.seat,
    grade: r.profile?.grade ?? null,
    school: r.profile?.school ?? null,
    status: r.profile?.status ?? null,
    phoneLast4: last4Of(r.profile?.phoneStudent),
    linkedProfileId: r.profile_id,
    match,
  };
}

/** 번호 일치 → 이름 일치 순. 이 계정에 이미 연결된 학생은 뺀다 */
function matchCandidates(
  rows: reportRepo.RptLinkRow[],
  member: { id: string; name: string; phone: string | null }
): ReportLinkCandidate[] {
  const phone = digits(member.phone);
  const byPhone = phone.length >= 10 ? rows.filter((r) => digits(r.profile?.phoneStudent) === phone) : [];
  const phoneKeys = new Set(byPhone.map((r) => r.key));
  const byName = rows.filter((r) => r.name === member.name.trim() && !phoneKeys.has(r.key));
  return [...byPhone.map((r) => toCandidate(r, "phone")), ...byName.map((r) => toCandidate(r, "name"))].filter(
    (c) => c.linkedProfileId !== member.id
  );
}

/**
 * 일괄 연결 화면 (/admin/reports "계정 연결"). 원장이 주 1회~월 1회 몰아서 연결한다(인터뷰 2026-12-01).
 * 활성 재원생 계정만 — 학생 본인 화면(rpt_get_my_report)이 활성 계정에서만 열리므로.
 */
export async function getLinkBoard(supabase: SupabaseClient): Promise<LinkBoard> {
  const [rows, { students }] = await Promise.all([
    reportRepo.getReportLinkRows(supabase),
    userService.getStudentsByStatus(supabase, "active", 1000),
  ]);
  const byProfile = new Map(rows.filter((r) => r.profile_id).map((r) => [r.profile_id as string, r]));
  const toAccount = (p: (typeof students)[number]): LinkBoardAccount => ({
    id: p.id,
    name: p.name,
    phoneLast4: last4Of(p.phone),
    school: p.school ?? null,
    grade: p.grade ?? null,
  });
  const unlinked: LinkBoard["unlinked"] = [];
  const linked: LinkBoard["linked"] = [];
  students
    .slice()
    .sort((a, b) => a.name.localeCompare(b.name, "ko"))
    .forEach((p) => {
      const row = byProfile.get(p.id);
      if (row) linked.push({ account: toAccount(p), student: toCandidate(row, "manual") });
      else
        unlinked.push({
          account: toAccount(p),
          candidates: matchCandidates(rows, { id: p.id, name: p.name, phone: p.phone ?? null }).filter(
            (c) => !c.linkedProfileId
          ),
        });
    });
  const freeStudents = rows
    .filter((r) => !r.profile_id)
    .map((r) => toCandidate(r, "manual"))
    .sort((a, b) => a.name.localeCompare(b.name, "ko"));
  return { unlinked, linked, freeStudents };
}

/** 아무 계정에도 연결 안 된 명부 학생 (후보가 없을 때 직접 찾기) */
export async function getFreeReportStudents(supabase: SupabaseClient): Promise<ReportLinkCandidate[]> {
  const rows = await reportRepo.getReportLinkRows(supabase);
  return rows
    .filter((r) => !r.profile_id)
    .map((r) => toCandidate(r, "manual"))
    .sort((a, b) => a.name.localeCompare(b.name, "ko"));
}

/** 여러 명 연결. 하나씩 저장하고 실패한 것만 돌려준다(한 계정 한 학생 규칙은 DB가 막음) */
export async function linkReportStudents(
  supabase: SupabaseClient,
  pairs: { studentKey: string; profileId: string }[]
): Promise<{ linked: number; failed: { profileId: string; error: string }[] }> {
  let linked = 0;
  const failed: { profileId: string; error: string }[] = [];
  for (const p of pairs) {
    try {
      await reportRepo.setReportProfileLink(supabase, p.studentKey, p.profileId);
      void audit(supabase, AUDIT_ACTIONS.REPORT_LINK, undefined, p.profileId);
      linked++;
    } catch (e) {
      failed.push({ profileId: p.profileId, error: errorText(e, "연결하지 못했습니다.") });
    }
  }
  return { linked, failed };
}

export async function linkReportStudent(
  supabase: SupabaseClient,
  studentKey: string,
  profileId: string
): Promise<ReportActionResult> {
  try {
    await reportRepo.setReportProfileLink(supabase, studentKey, profileId);
    void audit(supabase, AUDIT_ACTIONS.REPORT_LINK, undefined, profileId);
    return { success: true };
  } catch (e) {
    return { success: false, error: errorText(e, "계정을 연결하지 못했습니다.") };
  }
}

export async function unlinkReportStudent(
  supabase: SupabaseClient,
  studentKey: string,
  profileId: string
): Promise<ReportActionResult> {
  try {
    await reportRepo.setReportProfileLink(supabase, studentKey, null);
    void audit(supabase, AUDIT_ACTIONS.REPORT_UNLINK, undefined, profileId);
    return { success: true };
  } catch (e) {
    return { success: false, error: errorText(e, "연결을 해제하지 못했습니다.") };
  }
}

// ── 개인 링크·알림톡 발송 (Phase 15 단계 4) ────────────────────────────────

/** 링크 유효 기간 (발송 시각부터) */
export const REPORT_LINK_DAYS = 60;
/** 이 시간보다 오래 "보내는 중"이면 멈춘 것으로 보고 다시 보낼 수 있게 한다 */
const STALE_PENDING_MS = 10 * 60 * 1000;
/** 32바이트 base64url */
export const REPORT_TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

function base64url(bytes: Uint8Array): string {
  let s = "";
  bytes.forEach((b) => (s += String.fromCharCode(b)));
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** 추측할 수 없는 링크 토큰 (원문은 알림톡에만, DB에는 sha256만) */
export function newReportToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return base64url(bytes);
}

export async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/** 휴대폰 번호(숫자만). 010 등 휴대폰 형식이 아니면 null */
export function normalizeReportPhone(v: string | null | undefined): string | null {
  const d = digits(v);
  return /^01[0-9]{8,9}$/.test(d) ? d : null;
}

export interface ReportRecipient {
  audience: ReportAudience;
  phone: string | null;
  /** 보내지 않는 이유 */
  skip?: "no-phone" | "same-as-guardian";
}

/** 한 학생의 받는 사람(보호자·학생). 두 번호가 같으면 보호자로 한 번만 */
export function reportRecipients(student: Pick<ReportStudent, "profile">): ReportRecipient[] {
  const g = normalizeReportPhone(student.profile?.phoneGuardian);
  const s = normalizeReportPhone(student.profile?.phoneStudent);
  return [
    g ? { audience: "guardian", phone: g } : { audience: "guardian", phone: null, skip: "no-phone" },
    !s
      ? { audience: "student", phone: null, skip: "no-phone" }
      : s === g
        ? { audience: "student", phone: null, skip: "same-as-guardian" }
        : { audience: "student", phone: s },
  ];
}

const monthLabel = (ym: string) => `${Number(ym.slice(5, 7))}월`;

/** 알림톡 변수 "지난달대비" (plan의 값 규칙: 증가·감소·같음·기록 없음) */
export function reportDeltaLabel(currentSec: number, previousSec: number | null): string {
  if (previousSec == null) return "지난달 기록 없음";
  const diffMin = Math.round((currentSec - previousSec) / 60);
  if (diffMin === 0) return "지난달과 같음";
  return `지난달보다 ${fmtHM(Math.abs(diffMin) * 60)} ${diffMin > 0 ? "증가" : "감소"}`;
}

/** 서울 시각 기준 "1월 30일" */
function kstMonthDay(d: Date): string {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Seoul", month: "numeric", day: "numeric" })
    .formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("month")}월 ${get("day")}일`;
}

/** 알림톡 변수와 LMS 대체 본문 (Solapi 검수 템플릿과 같은 문장) */
export function buildReportMessage(input: {
  studentName: string;
  month: string;
  totalNetSec: number;
  previousNetSec: number | null;
  attendanceDays: number;
  expiresAt: Date;
  token: string;
  siteUrl: string;
}): { variables: Record<string, string>; fallbackText: string; logText: string } {
  const variables = {
    월: monthLabel(input.month),
    학생이름: input.studentName,
    순공부시간: fmtHM(input.totalNetSec),
    지난달대비: reportDeltaLabel(input.totalNetSec, input.previousNetSec),
    출석일: String(input.attendanceDays),
    만료일: kstMonthDay(input.expiresAt),
    토큰: input.token,
  };
  const body = (link: string) =>
    [
      `[스터디코어1.0] ${variables.월} 학습 리포트`,
      "",
      `${variables.학생이름} 학생의 ${variables.월} 학습 리포트가 준비되었습니다.`,
      "",
      `■ 순공부시간: ${variables.순공부시간} (${variables.지난달대비})`,
      `■ 출석일: ${variables.출석일}일`,
      "",
      "일자별 입·퇴실 기록과 지난달 비교는 아래 링크에서 확인하실 수 있습니다.",
      link,
      `링크는 ${variables.만료일}까지 열립니다.`,
      "",
      "※ 스터디코어1.0 재원생 학습관리 서비스에 따라 매월 학생과 보호자께 보내드리는 안내입니다.",
    ].join("\n");
  const base = input.siteUrl.replace(/\/+$/, "");
  return { variables, fallbackText: body(`${base}/report/${input.token}`), logText: body(`${base}/report/(개인 링크)`) };
}

/**
 * 서버 전용(service_role 클라이언트): 그 달 발송 대상을 계산하고 링크를 만들어 발송을 선점한다.
 * 이미 보낸 건·보내는 중인 건은 건너뛰고, 실패한 건은 새 링크로 다시 보낸다(이전 링크는 폐기).
 * 받는 사람은 클라이언트가 아니라 여기서 DB로 정한다(루트 CLAUDE.md 알림 규칙).
 */
export async function prepareReportSends(
  admin: SupabaseClient,
  input: { month: string; sentBy: string; siteUrl: string }
): Promise<{ jobs: ReportSendJob[]; alreadySent: number; inProgress: number; noPhone: number }> {
  const { month, sentBy, siteUrl } = input;
  const [{ dataset, corrections }, existing] = await Promise.all([
    loadReportDataset(admin),
    reportRepo.getReportSends(admin, month),
  ]);
  const byTarget = new Map(existing.map((r) => [`${r.studentKey}|${r.audience}`, r]));
  const getCorr = correctionGetter(corrections);
  const expiresAt = new Date(Date.now() + REPORT_LINK_DAYS * 24 * 60 * 60 * 1000);

  interface Plan {
    key: string;
    name: string;
    audience: ReportAudience;
    phone: string;
    phoneHash: string;
    token: string;
    tokenHash: string;
    prev: ReportSendRecord | undefined;
    message: ReturnType<typeof buildReportMessage>;
  }
  const plans: Plan[] = [];
  let alreadySent = 0;
  let inProgress = 0;
  let noPhone = 0;

  for (const s of dataset.students) {
    if (!s.months[month]) continue;
    const key = s.key || s.name;
    const mwp = computeMonthWithPrevious(s, month, dataset, getCorr);
    if (!mwp.current) continue;
    for (const r of reportRecipients(s)) {
      if (!r.phone) {
        if (r.skip === "no-phone") noPhone++;
        continue;
      }
      const prev = byTarget.get(`${key}|${r.audience}`);
      if (prev?.status === "sent") {
        alreadySent++;
        continue;
      }
      if (prev?.status === "pending" && Date.now() - Date.parse(prev.updatedAt) < STALE_PENDING_MS) {
        inProgress++;
        continue;
      }
      const token = newReportToken();
      plans.push({
        key,
        name: s.name,
        audience: r.audience,
        phone: r.phone,
        phoneHash: await sha256Hex(r.phone),
        token,
        tokenHash: await sha256Hex(token),
        prev,
        message: buildReportMessage({
          studentName: s.name,
          month,
          totalNetSec: mwp.current.totalNetSec,
          previousNetSec: mwp.previous ? mwp.previous.totalNetSec : null,
          attendanceDays: mwp.current.attendanceDays,
          expiresAt,
          token,
          siteUrl,
        }),
      });
    }
  }
  if (!plans.length) return { jobs: [], alreadySent, inProgress, noPhone };

  const links = await reportRepo.insertReportLinks(
    admin,
    plans.map((p) => ({
      token_hash: p.tokenHash,
      student_key: p.key,
      month,
      audience: p.audience,
      expires_at: expiresAt.toISOString(),
      created_by: sentBy,
    }))
  );
  const linkIdByHash = new Map(links.map((l) => [l.token_hash, l.id]));
  const linkOf = (p: Plan) => {
    const id = linkIdByHash.get(p.tokenHash);
    if (!id) throw new Error("리포트 링크 저장 결과가 맞지 않습니다.");
    return id;
  };

  const sendIdOf = new Map<Plan, string>();
  const newPlans = plans.filter((p) => !p.prev);
  const claimed = await reportRepo.claimNewReportSends(
    admin,
    newPlans.map((p) => ({
      student_key: p.key,
      month,
      audience: p.audience,
      link_id: linkOf(p),
      phone_hash: p.phoneHash,
      status: "pending" as const,
      sent_by: sentBy,
    }))
  );
  const claimedId = new Map(claimed.map((c) => [`${c.student_key}|${c.audience}`, c.id]));
  newPlans.forEach((p) => {
    const id = claimedId.get(`${p.key}|${p.audience}`);
    if (id) sendIdOf.set(p, id);
  });

  const oldLinks: string[] = [];
  for (const p of plans.filter((x) => x.prev)) {
    const prev = p.prev!;
    const ok = await reportRepo.claimRetryReportSend(admin, prev, {
      link_id: linkOf(p),
      phone_hash: p.phoneHash,
      attempts: prev.attempts + 1,
      sent_by: sentBy,
    });
    if (ok) {
      sendIdOf.set(p, prev.id);
      if (prev.linkId) oldLinks.push(prev.linkId);
    }
  }

  // 다른 화면이 먼저 선점해 쓰이지 않은 새 링크 + 다시 보내는 건의 이전 링크는 닫는다
  const unused = plans.filter((p) => !sendIdOf.has(p)).map(linkOf);
  await reportRepo.revokeReportLinks(admin, [...unused, ...oldLinks]);

  const jobs: ReportSendJob[] = plans
    .filter((p) => sendIdOf.has(p))
    .map((p) => ({
      sendId: sendIdOf.get(p)!,
      to: p.phone,
      recipientName: p.audience === "guardian" ? `${p.name} 보호자` : p.name,
      audience: p.audience,
      variables: p.message.variables,
      fallbackText: p.message.fallbackText,
      logText: p.message.logText,
    }));
  return { jobs, alreadySent, inProgress: inProgress + unused.length, noPhone };
}

// ── 보유 기간 정리 (마지막 출결 후 1년, 2026-12-01 원장 결정) ───────────────

export interface ExpiredReportStudent {
  key: string;
  name: string;
  seat: string | number | null;
  /** 마지막 출결일 "YYYY-MM-DD" */
  lastDate: string;
}

/** 서울 날짜 "YYYY-MM-DD" */
export function kstToday(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(now);
}

/**
 * 마지막 출결일이 1년보다 오래된 학생. 출결 기록이 한 번도 없는 학생(명부에만 있는 학생)은 여기서 고르지 않는다 —
 * 마지막 출결일이 없어 기준을 세울 수 없고, 명부를 올릴 때마다 다시 들어오기 때문이다.
 */
export function findExpiredReportStudents(
  students: Pick<ReportStudent, "key" | "name" | "seat" | "months">[],
  today: string
): ExpiredReportStudent[] {
  const cutoff = `${Number(today.slice(0, 4)) - 1}${today.slice(4)}`; // 1년 전 같은 날
  const out: ExpiredReportStudent[] = [];
  students.forEach((s) => {
    let last = "";
    Object.values(s.months).forEach((m) =>
      Object.keys(m.days ?? {}).forEach((d) => {
        if (d > last) last = d;
      })
    );
    if (last && last < cutoff) out.push({ key: s.key || s.name, name: s.name, seat: s.seat, lastDate: last });
  });
  return out.sort((a, b) => a.lastDate.localeCompare(b.lastDate));
}

/**
 * 서버 전용(service_role): 원장이 고른 학생 중 실제로 기간이 지난 학생만 지운다(화면 목록을 믿지 않고 다시 계산).
 * 지운 수와, 기간이 안 돼서 건너뛴 수를 돌려준다.
 */
export async function purgeExpiredReportStudents(
  admin: SupabaseClient,
  requestedKeys: string[]
): Promise<{ deleted: number; skipped: number }> {
  const students = await reportRepo.getReportStudents(admin);
  const expired = new Set(findExpiredReportStudents(students, kstToday()).map((s) => s.key));
  const keys = [...new Set(requestedKeys)].filter((k) => expired.has(k));
  await reportRepo.deleteReportStudents(admin, keys);
  return { deleted: keys.length, skipped: requestedKeys.length - keys.length };
}

/** 시험 발송 링크 유효 기간 */
export const REPORT_TEST_LINK_DAYS = 7;

/**
 * 서버 전용: 시험 발송 한 건 — 원장이 고른 학생의 리포트를 원장이 입력한 번호 하나로.
 * report_sends(발송 기록·중복 방지)에는 넣지 않으므로 실제 발송 대상·건수에 영향이 없다. 링크는 7일 뒤 닫힌다.
 */
export async function prepareReportTestSend(
  admin: SupabaseClient,
  input: { month: string; studentKey: string; phone: string; sentBy: string; siteUrl: string }
): Promise<ReportSendJob> {
  const phone = normalizeReportPhone(input.phone);
  if (!phone) throw new Error("휴대폰 번호(010으로 시작) 형식이 아닙니다.");
  const row = await reportRepo.getReportStudentByKey(admin, input.studentKey);
  if (!row || !row.data?.months?.[input.month]) throw new Error("그 달 출결이 있는 학생이 아닙니다.");
  const [meta, corrections] = await Promise.all([
    reportRepo.getReportMeta(admin),
    reportRepo.getCorrectionsByStudent(admin, row.key),
  ]);
  const getCorr: GetCorrection = (_k, date) => corrections[date] ?? null;
  const mwp = computeMonthWithPrevious({ key: row.key, name: row.name, months: row.data.months }, input.month, meta, getCorr);
  if (!mwp.current) throw new Error("그 달 리포트를 계산하지 못했습니다.");

  const expiresAt = new Date(Date.now() + REPORT_TEST_LINK_DAYS * 24 * 60 * 60 * 1000);
  const token = newReportToken();
  await reportRepo.insertReportLinks(admin, [
    {
      token_hash: await sha256Hex(token),
      student_key: row.key,
      month: input.month,
      audience: "guardian",
      expires_at: expiresAt.toISOString(),
      created_by: input.sentBy,
    },
  ]);
  const message = buildReportMessage({
    studentName: row.name,
    month: input.month,
    totalNetSec: mwp.current.totalNetSec,
    previousNetSec: mwp.previous ? mwp.previous.totalNetSec : null,
    attendanceDays: mwp.current.attendanceDays,
    expiresAt,
    token,
    siteUrl: input.siteUrl,
  });
  return {
    to: phone,
    recipientName: `${row.name} (시험 발송)`,
    audience: "guardian",
    variables: message.variables,
    fallbackText: message.fallbackText,
    logText: message.logText,
  };
}

/** 서버 전용: Edge Function 호출이 실패하면 선점한 건을 실패로 돌려 다시 보낼 수 있게 */
export async function failReportSends(admin: SupabaseClient, sendIds: string[], message: string): Promise<void> {
  await reportRepo.markReportSendsFailed(admin, sendIds, message);
}

/** 원장 화면: 그 달 발송 기록 */
export async function getReportSendRecords(supabase: SupabaseClient, month: string): Promise<ReportSendRecord[]> {
  return reportRepo.getReportSends(supabase, month);
}

/** 원장 화면: 링크 한 개 폐기 (같은 학생의 다른 받는 사람 링크는 그대로) */
export async function revokeReportLink(supabase: SupabaseClient, linkId: string): Promise<ReportActionResult> {
  try {
    await reportRepo.revokeReportLinks(supabase, [linkId]);
    void audit(supabase, AUDIT_ACTIONS.REPORT_LINK_REVOKE, undefined, linkId);
    return { success: true };
  } catch (e) {
    return { success: false, error: errorText(e, "링크를 폐기하지 못했습니다.") };
  }
}

/**
 * 서버 전용: 개인 링크로 리포트 조회. 없음·폐기·만료는 모두 null(어느 쪽인지 화면에 드러내지 않음).
 * 열람 기록 실패는 화면을 막지 않고 로그만 남긴다.
 */
export async function getReportByToken(
  admin: SupabaseClient,
  token: string
): Promise<{ data: ReportViewData; month: string; expiresAt: string } | null> {
  if (!REPORT_TOKEN_RE.test(token)) return null;
  const link = await reportRepo.getReportLinkByHash(admin, await sha256Hex(token));
  if (!link || link.revoked_at || Date.parse(link.expires_at) <= Date.now()) return null;
  const row = await reportRepo.getReportStudentByKey(admin, link.student_key);
  if (!row || !row.data?.months?.[link.month]) return null;
  const [meta, corrections] = await Promise.all([
    reportRepo.getReportMeta(admin),
    reportRepo.getCorrectionsByStudent(admin, row.key),
  ]);
  try {
    await reportRepo.recordReportLinkOpen(admin, link);
  } catch (e) {
    logger.exception(e, "리포트 링크 열람 기록 실패");
  }
  return { data: toReportViewData(row, meta, corrections, link.month), month: link.month, expiresAt: link.expires_at };
}

/** 재원생 본인 리포트 (/my/report). 연결 전·비활성이면 null */
export async function getMyReport(supabase: SupabaseClient): Promise<ReportViewData | null> {
  const data = (await reportRepo.getMyReport(supabase)) as ReportViewData | null;
  if (!data || !data.student) return null;
  return {
    ...data,
    months: data.months ?? [],
    openDays: data.openDays ?? {},
    classAverages: data.classAverages ?? {},
    corrections: data.corrections ?? {},
  };
}
