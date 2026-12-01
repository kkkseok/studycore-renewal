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
  ReportStudent,
} from "./model";

export type ReportActionResult = { success: true } | { success: false; error: string };

const errorText = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);

/** 감사 로그 (실패해도 본 작업을 막지 않음). 학생 이름은 남기지 않고 개수·월·날짜만 */
async function audit(
  supabase: SupabaseClient,
  action: AuditAction,
  changes: Record<string, unknown>
): Promise<void> {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;
  void createAuditLog(supabase, {
    actorId: user.id,
    action,
    resourceType: AUDIT_RESOURCES.REPORT,
    changes,
  });
}

/**
 * 출결 엑셀 반영: 현재 데이터 + 새 월 병합 → 반 평균 재계산 → 저장.
 * current는 바꾸지 않는다(복사본에 병합).
 */
export async function applyAttendanceUpload(
  supabase: SupabaseClient,
  current: ReportDataset,
  corrections: Record<string, ReportCorrection>,
  incoming: ReportDataset
): Promise<ReportActionResult> {
  try {
    const merged = mergeDatasets(structuredClone(current), structuredClone(incoming));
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
 */
export async function applyRosterUpload(
  supabase: SupabaseClient,
  current: ReportDataset,
  corrections: Record<string, ReportCorrection>,
  roster: RosterRecord[]
): Promise<ReportActionResult> {
  try {
    const { dataset, report } = applyRosterToDataset(structuredClone(current), roster);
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

/**
 * 자동퇴장 보정 저장. 붙여 넣은 기록을 여기서 다시 계산해 화면 계산과 저장값이 어긋나지 않게 한다.
 * 저장 후 반 평균도 다시 계산해 둔다.
 */
export async function saveCorrection(
  supabase: SupabaseClient,
  dataset: ReportDataset,
  corrections: Record<string, ReportCorrection>,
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
    const next = { ...corrections, [`${studentKey}|${date}`]: payload };
    await reportRepo.updateClassAverages(supabase, computeClassAverages(dataset, correctionGetter(next)));
    void audit(supabase, AUDIT_ACTIONS.REPORT_CORRECTION_SAVE, { date, netSec: payload.netSec });
    return { success: true, correction: payload };
  } catch (e) {
    return { success: false, error: errorText(e, "보정을 저장하지 못했습니다.") };
  }
}

export async function removeCorrection(
  supabase: SupabaseClient,
  dataset: ReportDataset,
  corrections: Record<string, ReportCorrection>,
  studentKey: string,
  date: string
): Promise<ReportActionResult> {
  try {
    await reportRepo.deleteCorrection(supabase, studentKey, date);
    const next = { ...corrections };
    delete next[`${studentKey}|${date}`];
    await reportRepo.updateClassAverages(supabase, computeClassAverages(dataset, correctionGetter(next)));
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
  student: ReportStudent,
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
