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
  ReportAudience,
  ReportMonth,
  ReportSendRecord,
  ReportSendStatus,
  ReportStudent,
  RosterProfile,
} from "./model";

export interface RptStudentRow {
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

// ── 계정 연결·학생별 조회 (Phase 15 단계 3, 067) ─────────────────────────────
// 주의: saveReportDataset은 profile_id를 보내지 않는다 — upsert는 보낸 칸만 갱신하므로 연결이 유지된다.

export interface RptLinkRow {
  key: string;
  name: string;
  seat: number | null;
  profile: RosterProfile | null;
  profile_id: string | null;
}

/** 연결 후보용 가벼운 목록 (출결 data 제외) */
export async function getReportLinkRows(supabase: SupabaseClient): Promise<RptLinkRow[]> {
  const { data, error } = await supabase
    .from("rpt_students")
    .select("key, name, seat, profile, profile_id")
    .returns<RptLinkRow[]>();
  if (error) throw new Error(`리포트 학생 목록 조회 실패: ${error.message}`);
  return data ?? [];
}

/** 계정에 연결된 리포트 학생 (없으면 null) */
export async function getReportStudentByProfileId(
  supabase: SupabaseClient,
  profileId: string
): Promise<(RptStudentRow & { profile_id: string }) | null> {
  const { data, error } = await supabase
    .from("rpt_students")
    .select("key, name, phone4, seat, phones, profile, data, profile_id")
    .eq("profile_id", profileId)
    .maybeSingle<RptStudentRow & { profile_id: string }>();
  if (error) throw new Error(`리포트 학생 조회 실패: ${error.message}`);
  return data;
}

/** 한 학생의 보정: 날짜 → 보정 */
export async function getCorrectionsByStudent(
  supabase: SupabaseClient,
  studentKey: string
): Promise<Record<string, ReportCorrection>> {
  const { data, error } = await supabase
    .from("rpt_corrections")
    .select("student_key, date, payload")
    .eq("student_key", studentKey)
    .returns<RptCorrectionRow[]>();
  if (error) throw new Error(`리포트 보정 조회 실패: ${error.message}`);
  const out: Record<string, ReportCorrection> = {};
  (data ?? []).forEach((row) => {
    out[row.date] = row.payload;
  });
  return out;
}

/** 연결(profileId) 또는 해제(null). 한 계정은 한 학생에만 (유니크 인덱스) */
export async function setReportProfileLink(
  supabase: SupabaseClient,
  studentKey: string,
  profileId: string | null
): Promise<void> {
  const { data, error } = await supabase
    .from("rpt_students")
    .update({ profile_id: profileId })
    .eq("key", studentKey)
    .select("key");
  if (error) {
    if (error.code === "23505") throw new Error("이 계정은 이미 다른 리포트 학생과 연결돼 있습니다.");
    throw new Error(`계정 연결 저장 실패: ${error.message}`);
  }
  if (!data || data.length === 0) throw new Error("리포트 학생을 찾지 못했습니다. 권한이나 데이터를 확인하세요.");
}

/** 로그인한 재원생 본인 리포트 (rpt_get_my_report). 연결 전이면 null */
export async function getMyReport(supabase: SupabaseClient): Promise<unknown> {
  const { data, error } = await supabase.rpc("rpt_get_my_report");
  if (error) throw new Error(`리포트 조회 실패: ${error.message}`);
  return data;
}

/** 키로 리포트 학생 한 명 (링크 열람·발송용, 서버 service_role) */
export async function getReportStudentByKey(
  supabase: SupabaseClient,
  key: string
): Promise<RptStudentRow | null> {
  const { data, error } = await supabase
    .from("rpt_students")
    .select("key, name, phone4, seat, phones, profile, data")
    .eq("key", key)
    .maybeSingle<RptStudentRow>();
  if (error) throw new Error(`리포트 학생 조회 실패: ${error.message}`);
  return data;
}

// ── 개인 링크·발송 기록 (068) ───────────────────────────────────────────────

interface ReportLinkRow {
  id: string;
  token_hash: string;
  student_key: string;
  month: string;
  audience: ReportAudience;
  expires_at: string;
  revoked_at: string | null;
  open_count: number;
  first_opened_at: string | null;
}

interface ReportSendRow {
  id: string;
  student_key: string;
  month: string;
  audience: ReportAudience;
  status: ReportSendStatus;
  sent_via: "alimtalk" | "sms" | null;
  error: string | null;
  attempts: number;
  sent_at: string | null;
  updated_at: string;
  link_id: string | null;
  link: { revoked_at: string | null; expires_at: string; open_count: number; last_opened_at: string | null } | null;
}

const SEND_COLUMNS =
  "id, student_key, month, audience, status, sent_via, error, attempts, sent_at, updated_at, link_id, " +
  "link:report_links(revoked_at, expires_at, open_count, last_opened_at)";

function toSendRecord(r: ReportSendRow): ReportSendRecord {
  return {
    id: r.id,
    studentKey: r.student_key,
    month: r.month,
    audience: r.audience,
    status: r.status,
    sentVia: r.sent_via,
    error: r.error,
    attempts: r.attempts,
    sentAt: r.sent_at,
    updatedAt: r.updated_at,
    linkId: r.link_id,
    link: r.link
      ? {
          revokedAt: r.link.revoked_at,
          expiresAt: r.link.expires_at,
          openCount: r.link.open_count,
          lastOpenedAt: r.link.last_opened_at,
        }
      : null,
  };
}

export async function getReportSends(supabase: SupabaseClient, month: string): Promise<ReportSendRecord[]> {
  const { data, error } = await supabase
    .from("report_sends")
    .select(SEND_COLUMNS)
    .eq("month", month)
    .returns<ReportSendRow[]>();
  if (error) throw new Error(`발송 기록 조회 실패: ${error.message}`);
  return (data ?? []).map(toSendRecord);
}

export async function insertReportLinks(
  supabase: SupabaseClient,
  rows: {
    token_hash: string;
    student_key: string;
    month: string;
    audience: ReportAudience;
    expires_at: string;
    created_by: string;
  }[]
): Promise<{ id: string; token_hash: string }[]> {
  if (!rows.length) return [];
  const { data, error } = await supabase.from("report_links").insert(rows).select("id, token_hash");
  if (error) throw new Error(`리포트 링크 저장 실패: ${error.message}`);
  return data ?? [];
}

/** 새 발송 선점. 이미 있는(같은 학생·월·받는 사람) 줄은 건너뛰고, 실제로 들어간 줄만 돌려준다 */
export async function claimNewReportSends(
  supabase: SupabaseClient,
  rows: {
    student_key: string;
    month: string;
    audience: ReportAudience;
    link_id: string;
    phone_hash: string;
    status: "pending";
    sent_by: string;
  }[]
): Promise<{ id: string; student_key: string; audience: ReportAudience }[]> {
  if (!rows.length) return [];
  const { data, error } = await supabase
    .from("report_sends")
    .upsert(rows, { onConflict: "student_key,month,audience", ignoreDuplicates: true })
    .select("id, student_key, audience");
  if (error) throw new Error(`발송 선점 실패: ${error.message}`);
  return data ?? [];
}

/**
 * 실패·멈춘 발송 다시 선점. 읽은 뒤 바뀌지 않은 줄(같은 상태·같은 updated_at)만 바꾼다 —
 * 두 화면에서 동시에 눌러도 한 번만 보내게.
 */
export async function claimRetryReportSend(
  supabase: SupabaseClient,
  prev: { id: string; status: ReportSendStatus; updatedAt: string },
  patch: { link_id: string; phone_hash: string; attempts: number; sent_by: string }
): Promise<boolean> {
  const { data, error } = await supabase
    .from("report_sends")
    .update({ ...patch, status: "pending", error: null, sent_via: null, updated_at: new Date().toISOString() })
    .eq("id", prev.id)
    .eq("status", prev.status)
    .eq("updated_at", prev.updatedAt)
    .select("id");
  if (error) throw new Error(`재발송 선점 실패: ${error.message}`);
  return !!data && data.length > 0;
}

export async function markReportSendsFailed(supabase: SupabaseClient, ids: string[], message: string): Promise<void> {
  if (!ids.length) return;
  const { error } = await supabase
    .from("report_sends")
    .update({ status: "failed", error: message, updated_at: new Date().toISOString() })
    .in("id", ids)
    .eq("status", "pending");
  if (error) throw new Error(`발송 실패 기록 실패: ${error.message}`);
}

export async function revokeReportLinks(supabase: SupabaseClient, ids: string[]): Promise<void> {
  if (!ids.length) return;
  const { error } = await supabase
    .from("report_links")
    .update({ revoked_at: new Date().toISOString() })
    .in("id", ids)
    .is("revoked_at", null);
  if (error) throw new Error(`링크 폐기 실패: ${error.message}`);
}

export async function getReportLinkByHash(supabase: SupabaseClient, tokenHash: string): Promise<ReportLinkRow | null> {
  const { data, error } = await supabase
    .from("report_links")
    .select("id, token_hash, student_key, month, audience, expires_at, revoked_at, open_count, first_opened_at")
    .eq("token_hash", tokenHash)
    .maybeSingle<ReportLinkRow>();
  if (error) throw new Error(`리포트 링크 조회 실패: ${error.message}`);
  return data;
}

export async function recordReportLinkOpen(supabase: SupabaseClient, link: ReportLinkRow): Promise<void> {
  const now = new Date().toISOString();
  const { error } = await supabase
    .from("report_links")
    .update({
      open_count: link.open_count + 1,
      first_opened_at: link.first_opened_at ?? now,
      last_opened_at: now,
    })
    .eq("id", link.id);
  if (error) throw new Error(`열람 기록 실패: ${error.message}`);
}

/**
 * 리포트 학생 기록 삭제(보유 기간 정리). 보정·발송 기록·링크 → 학생 순으로 지운다. 서버(service_role) 전용.
 * 한 번에 100명씩. 중간에 실패하면 throw — 다시 누르면 남은 것부터 이어서 지워진다.
 */
export async function deleteReportStudents(supabase: SupabaseClient, keys: string[]): Promise<void> {
  for (let i = 0; i < keys.length; i += 100) {
    const chunk = keys.slice(i, i + 100);
    for (const [table, column] of [
      ["rpt_corrections", "student_key"],
      ["report_sends", "student_key"],
      ["report_links", "student_key"],
      ["rpt_students", "key"],
    ] as const) {
      const { error } = await supabase.from(table).delete().in(column, chunk);
      if (error) throw new Error(`${table} 삭제 실패: ${error.message}`);
    }
  }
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
