/**
 * 월간 학습 리포트 서비스 (Phase 15)
 * 집계 규칙은 calc/*(대시보드 이식본)에 있고, 여기서는 조회와 조합만 한다.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import * as reportRepo from "./repository";
import { computeClassAverages, computeMonth } from "./calc/aggregate";
import { assignPhones, mergeDatasets } from "./calc/ingest";
import { applyRosterToDataset, type RosterRecord } from "./calc/roster";
import { parseEventLog } from "./calc/corrections";
import { AUDIT_ACTIONS, AUDIT_RESOURCES, createAuditLog, type AuditAction } from "@/lib/audit";
import type {
  ClassAverage,
  ComputedMonth,
  GetCorrection,
  ReportCorrection,
  ReportDataset,
  ReportLinkCandidate,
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
    const { dataset, report } = applyRosterToDataset(current, roster);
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
      months: row.data?.months ?? {},
    },
    months: meta.months,
    openDays: meta.openDays,
    classAverages: meta.classAverages,
    corrections,
  };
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
  const phone = digits(member.phone);
  const toCandidate = (r: (typeof rows)[number], match: "phone" | "name"): ReportLinkCandidate => ({
    key: r.key,
    name: r.name,
    seat: r.seat,
    grade: r.profile?.grade ?? null,
    school: r.profile?.school ?? null,
    status: r.profile?.status ?? null,
    linkedProfileId: r.profile_id,
    match,
  });
  const byPhone = phone.length >= 10 ? rows.filter((r) => digits(r.profile?.phoneStudent) === phone) : [];
  const phoneKeys = new Set(byPhone.map((r) => r.key));
  const byName = rows.filter((r) => r.name === member.name.trim() && !phoneKeys.has(r.key));
  return [...byPhone.map((r) => toCandidate(r, "phone")), ...byName.map((r) => toCandidate(r, "name"))].filter(
    (c) => c.linkedProfileId !== member.id
  );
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
