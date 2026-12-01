/**
 * 월간 학습 리포트 저장소 — rpt_* 표 (studycore-dashboard와 공유)
 *
 * 권한: rpt_* 표의 RLS는 지금 대시보드 전용 이메일 화이트리스트(rpt_is_admin)만 허용한다.
 * 홈페이지 원장 계정으로 읽고 쓰려면 정책 추가가 필요하다(Phase 15 마이그레이션 066).
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  ClassAverage,
  ReportCorrection,
  ReportDataset,
  ReportMonth,
  ReportStudent,
  RosterProfile,
} from "./model";

interface RptStudentRow {
  key: string;
  name: string;
  phone4: string;
  seat: number | null;
  phones: string[] | null;
  profile: RosterProfile | null;
  data: { months?: Record<string, ReportMonth> } | null;
}

interface RptMetaRow {
  months: string[] | null;
  open_days: Record<string, string[]> | null;
  class_averages: Record<string, ClassAverage> | null;
}

interface RptCorrectionRow {
  student_key: string;
  date: string;
  payload: ReportCorrection;
}

export interface ReportMeta {
  months: string[];
  openDays: Record<string, string[]>;
  classAverages: Record<string, ClassAverage>;
}

export async function getReportMeta(supabase: SupabaseClient): Promise<ReportMeta> {
  const { data, error } = await supabase
    .from("rpt_meta")
    .select("months, open_days, class_averages")
    .eq("id", 1)
    .maybeSingle<RptMetaRow>();
  if (error) throw new Error(`리포트 메타 조회 실패: ${error.message}`);
  return {
    months: data?.months ?? [],
    openDays: data?.open_days ?? {},
    classAverages: data?.class_averages ?? {},
  };
}

/** 대시보드 loadAll()과 같은 모양으로 학생을 돌려준다 */
export async function getReportStudents(supabase: SupabaseClient): Promise<ReportStudent[]> {
  const { data, error } = await supabase
    .from("rpt_students")
    .select("key, name, phone4, seat, phones, profile, data")
    .returns<RptStudentRow[]>();
  if (error) throw new Error(`리포트 학생 조회 실패: ${error.message}`);
  return (data ?? []).map((row) => {
    const phones = row.phones ?? [];
    return {
      key: row.key,
      name: row.name,
      phoneLast4: row.phone4,
      seat: row.seat,
      loginPhones: phones,
      phoneFromRoster: phones.length > 0,
      profile: row.profile,
      months: row.data?.months ?? {},
    };
  });
}

/**
 * 데이터셋 저장 — 대시보드 saveDataset과 같은 모양으로 쓴다(병행 기간 동안 두 앱이 같은 행을 읽음).
 * 메타 1행 + 학생 전체 upsert(key 기준, 200행씩). 학생 행은 지우지 않는다.
 */
export async function saveReportDataset(
  supabase: SupabaseClient,
  dataset: ReportDataset
): Promise<void> {
  const now = new Date().toISOString();
  const { error: metaError } = await supabase.from("rpt_meta").upsert({
    id: 1,
    months: dataset.months,
    open_days: dataset.openDays,
    class_averages: dataset.classAverages || {},
    updated_at: now,
  });
  if (metaError) throw new Error(`리포트 메타 저장 실패: ${metaError.message}`);

  const rows = dataset.students.map((s) => ({
    key: s.key || s.name,
    name: s.name,
    phone4: s.phoneLast4,
    seat: s.seat == null ? null : s.seat,
    phones: s.loginPhones || [],
    profile: s.profile || {},
    data: { months: s.months },
    updated_at: now,
  }));
  for (let i = 0; i < rows.length; i += 200) {
    const { error } = await supabase.from("rpt_students").upsert(rows.slice(i, i + 200));
    if (error) throw new Error(`리포트 학생 저장 실패: ${error.message}`);
  }
}

/** 반 평균만 갱신 (보정 저장·삭제 뒤) */
export async function updateClassAverages(
  supabase: SupabaseClient,
  classAverages: Record<string, ClassAverage>
): Promise<void> {
  const { error } = await supabase
    .from("rpt_meta")
    .update({ class_averages: classAverages, updated_at: new Date().toISOString() })
    .eq("id", 1);
  if (error) throw new Error(`반 평균 저장 실패: ${error.message}`);
}

export async function upsertCorrection(
  supabase: SupabaseClient,
  studentKey: string,
  date: string,
  payload: ReportCorrection
): Promise<void> {
  const { error } = await supabase.from("rpt_corrections").upsert({
    student_key: studentKey,
    date,
    payload,
    updated_at: new Date().toISOString(),
  });
  if (error) throw new Error(`보정 저장 실패: ${error.message}`);
}

export async function deleteCorrection(
  supabase: SupabaseClient,
  studentKey: string,
  date: string
): Promise<void> {
  const { error } = await supabase
    .from("rpt_corrections")
    .delete()
    .eq("student_key", studentKey)
    .eq("date", date);
  if (error) throw new Error(`보정 삭제 실패: ${error.message}`);
}

/** 보정값: "학생키|날짜" → 보정 */
export async function getReportCorrections(
  supabase: SupabaseClient
): Promise<Record<string, ReportCorrection>> {
  const { data, error } = await supabase
    .from("rpt_corrections")
    .select("student_key, date, payload")
    .returns<RptCorrectionRow[]>();
  if (error) throw new Error(`리포트 보정 조회 실패: ${error.message}`);
  const out: Record<string, ReportCorrection> = {};
  (data ?? []).forEach((row) => {
    out[`${row.student_key}|${row.date}`] = row.payload;
  });
  return out;
}
