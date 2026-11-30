/**
 * Consultation 도메인 - 리포지토리
 *
 * 이 파일에는 Supabase DB 쿼리만 포함합니다.
 * ⚠️ 비즈니스 로직 금지 → service.ts
 * ⚠️ 타입/스키마 정의 금지 → model.ts
 */

import { SupabaseClient } from "@supabase/supabase-js";
import type {
  Consultation,
  ConsultationListItem,
  ConsultationLog,
  ConsultationOutcomeInput,
  ConsultationSummary,
  ConsultationTab,
  CreateConsultationInput,
  MatchedProfile,
} from "./model";

const SUMMARY_COLUMNS =
  "id, name, phone, grade, inquired_at, status, outcome, program, season_year, student_key, profile_id";

/** 목록 조회용: 상담 + 마지막 기록 1건 */
const LIST_SELECT = "*, last_log:consultation_logs(content, created_at, method)";

type ListRow = Consultation & {
  last_log: Array<Pick<ConsultationLog, "content" | "created_at" | "method">> | null;
};

/**
 * 상담 신청 생성
 */
export async function createConsultation(
  supabase: SupabaseClient,
  data: Omit<CreateConsultationInput, "status"> & { status: string }
): Promise<Consultation> {
  const { data: consultation, error } = await supabase
    .from("consultations")
    .insert(data)
    .select()
    .single();

  if (error) {
    throw new Error(`상담 신청 저장 실패: ${error.message}`);
  }

  return consultation;
}

/**
 * 수동 접수 행 생성 (스태프). 결과·연결 값은 넣지 않는다 (RLS INSERT 정책).
 */
export async function insertManualConsultation(
  supabase: SupabaseClient,
  row: Record<string, unknown>
): Promise<Consultation> {
  const { data, error } = await supabase
    .from("consultations")
    .insert(row)
    .select()
    .single();

  if (error) {
    throw new Error(`문의 등록 실패: ${error.message}`);
  }

  return data;
}

/**
 * 탭 조건을 쿼리에 적용
 * - todo: 신규이거나, 종료 전이면서 다음 조치일이 오늘 이전
 * - active: 종료 전 전체
 * - closed: 종료
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function applyTab<Q extends { or: any; eq: any; neq: any }>(
  query: Q,
  tab: ConsultationTab,
  today: string
): Q {
  if (tab === "todo") {
    return query.or(
      `status.eq.new,and(status.neq.done,next_action_at.lte.${today})`
    );
  }
  if (tab === "active") return query.neq("status", "done");
  if (tab === "closed") return query.eq("status", "done");
  return query;
}

/**
 * 상담 목록 조회 (어드민용) — 탭·검색·페이지
 */
export async function getConsultations(
  supabase: SupabaseClient,
  options: {
    tab: ConsultationTab;
    today: string;
    /** 이름 또는 연락처(숫자) 부분 일치. 호출측에서 특수문자를 제거해 넘긴다 */
    search?: string;
    limit: number;
    offset: number;
  }
): Promise<{ data: ConsultationListItem[]; count: number }> {
  let query = supabase
    .from("consultations")
    .select(LIST_SELECT, { count: "exact" })
    .order("created_at", {
      referencedTable: "consultation_logs",
      ascending: false,
    })
    .limit(1, { referencedTable: "consultation_logs" });

  query = applyTab(query, options.tab, options.today);

  if (options.search) {
    query = query.or(
      `name.ilike.%${options.search}%,phone.ilike.%${options.search}%`
    );
  }

  // 할 일: 조치일이 오래 지난 것부터(조치일 없는 신규가 맨 위). 그 외: 최근 문의부터
  if (options.tab === "todo") {
    query = query
      .order("next_action_at", { ascending: true, nullsFirst: true })
      .order("created_at", { ascending: false });
  } else {
    query = query
      .order("inquired_at", { ascending: false })
      .order("created_at", { ascending: false });
  }

  const { data, error, count } = await query.range(
    options.offset,
    options.offset + options.limit - 1
  );

  if (error) {
    throw new Error(`상담 목록 조회 실패: ${error.message}`);
  }

  const rows = ((data ?? []) as unknown as ListRow[]).map((row) => ({
    ...row,
    last_log: row.last_log?.[0] ?? null,
  }));

  return { data: rows, count: count || 0 };
}

/**
 * 탭별 건수
 */
export async function countConsultationsByTab(
  supabase: SupabaseClient,
  tab: ConsultationTab,
  today: string
): Promise<number> {
  const query = applyTab(
    supabase.from("consultations").select("id", { count: "exact", head: true }),
    tab,
    today
  );
  const { count, error } = await query;

  if (error) {
    throw new Error(`상담 건수 조회 실패: ${error.message}`);
  }

  return count ?? 0;
}

/**
 * 상담 상세 조회
 */
export async function getConsultationById(
  supabase: SupabaseClient,
  id: string
): Promise<Consultation | null> {
  const { data, error } = await supabase
    .from("consultations")
    .select("*")
    .eq("id", id)
    .single();

  if (error) {
    if (error.code === "PGRST116") {
      return null; // 레코드 없음
    }
    throw new Error(`상담 조회 실패: ${error.message}`);
  }

  return data;
}

/**
 * 상담 부분 업데이트 (원장 전용 — RLS UPDATE 정책)
 */
export async function updateConsultation(
  supabase: SupabaseClient,
  id: string,
  patch: Record<string, unknown>
): Promise<Consultation> {
  const { data, error } = await supabase
    .from("consultations")
    .update(patch)
    .eq("id", id)
    .select()
    .single();

  if (error) {
    throw new Error(`상담 저장 실패: ${error.message}`);
  }

  return data;
}

/**
 * 여러 상담을 같은 학생으로 묶기
 */
export async function setStudentKey(
  supabase: SupabaseClient,
  ids: string[],
  studentKey: string
): Promise<void> {
  const { error } = await supabase
    .from("consultations")
    .update({ student_key: studentKey })
    .in("id", ids);

  if (error) {
    throw new Error(`같은 학생 연결 실패: ${error.message}`);
  }
}

/**
 * 상담 상태 업데이트
 */
export async function updateConsultationStatus(
  supabase: SupabaseClient,
  id: string,
  status: string
): Promise<Consultation> {
  return updateConsultation(supabase, id, { status });
}

/**
 * 상담 결과(대상 리드 여부·제외 사유·등록 여부) 업데이트
 */
export async function updateConsultationOutcome(
  supabase: SupabaseClient,
  id: string,
  outcome: ConsultationOutcomeInput
): Promise<Consultation> {
  return updateConsultation(supabase, id, outcome);
}

/**
 * 상담 기록 목록 (오래된 것부터)
 */
export async function getConsultationLogs(
  supabase: SupabaseClient,
  consultationId: string
): Promise<ConsultationLog[]> {
  const { data, error } = await supabase
    .from("consultation_logs")
    .select(
      "id, consultation_id, author_id, method, content, created_at, author:profiles(name)"
    )
    .eq("consultation_id", consultationId)
    .order("created_at", { ascending: true });

  if (error) {
    throw new Error(`상담 기록 조회 실패: ${error.message}`);
  }

  return (data ?? []) as unknown as ConsultationLog[];
}

/**
 * 기록 + 다음 조치일 저장 (add_consultation_log RPC — 활성 스태프)
 */
export async function addConsultationLog(
  supabase: SupabaseClient,
  params: {
    consultationId: string;
    method: string;
    content: string;
    nextActionAt: string | null;
    nextActionNote: string | null;
  }
): Promise<string> {
  const { data, error } = await supabase.rpc("add_consultation_log", {
    p_consultation_id: params.consultationId,
    p_method: params.method,
    p_content: params.content,
    p_next_action_at: params.nextActionAt,
    p_next_action_note: params.nextActionNote,
  });

  if (error) {
    throw new Error(`상담 기록 저장 실패: ${error.message}`);
  }

  return data as string;
}

/**
 * 같은 연락처의 다른 문의 (같은 사람 후보·이전 이력)
 */
export async function findConsultationsByPhone(
  supabase: SupabaseClient,
  phone: string,
  excludeId?: string
): Promise<ConsultationSummary[]> {
  let query = supabase
    .from("consultations")
    .select(SUMMARY_COLUMNS)
    .eq("phone", phone)
    .order("inquired_at", { ascending: false })
    .limit(20);

  if (excludeId) {
    query = query.neq("id", excludeId);
  }

  const { data, error } = await query;

  if (error) {
    throw new Error(`기존 문의 조회 실패: ${error.message}`);
  }

  return (data ?? []) as ConsultationSummary[];
}

/**
 * 같은 학생으로 묶인 다른 문의
 */
export async function findConsultationsByStudentKey(
  supabase: SupabaseClient,
  studentKey: string,
  excludeId: string
): Promise<ConsultationSummary[]> {
  const { data, error } = await supabase
    .from("consultations")
    .select(SUMMARY_COLUMNS)
    .eq("student_key", studentKey)
    .neq("id", excludeId)
    .order("inquired_at", { ascending: false })
    .limit(20);

  if (error) {
    throw new Error(`연결된 문의 조회 실패: ${error.message}`);
  }

  return (data ?? []) as ConsultationSummary[];
}

/**
 * 재원생 프로필에 연결된 문의 (회원 상세의 "등록 전 문의")
 */
export async function findConsultationsByProfile(
  supabase: SupabaseClient,
  profileId: string
): Promise<Consultation[]> {
  const { data, error } = await supabase
    .from("consultations")
    .select("*")
    .eq("profile_id", profileId)
    .order("inquired_at", { ascending: false });

  if (error) {
    throw new Error(`등록 전 문의 조회 실패: ${error.message}`);
  }

  return data ?? [];
}

/**
 * 연락처(본인 또는 학부모)가 일치하는 재원생
 */
export async function findStudentProfilesByPhone(
  supabase: SupabaseClient,
  phone: string
): Promise<MatchedProfile[]> {
  const { data, error } = await supabase
    .from("profiles")
    .select("id, name, status")
    .eq("role", "student")
    .or(`phone.eq.${phone},parent_phone.eq.${phone}`)
    .limit(10);

  if (error) {
    throw new Error(`재원생 조회 실패: ${error.message}`);
  }

  return (data ?? []) as MatchedProfile[];
}

/**
 * 재원생 프로필 요약 (연결된 재원생 표시용)
 */
export async function getProfileSummary(
  supabase: SupabaseClient,
  profileId: string
): Promise<MatchedProfile | null> {
  const { data, error } = await supabase
    .from("profiles")
    .select("id, name, status")
    .eq("id", profileId)
    .maybeSingle();

  if (error) {
    throw new Error(`재원생 조회 실패: ${error.message}`);
  }

  return (data as MatchedProfile | null) ?? null;
}

/**
 * 상담 삭제
 */
export async function deleteConsultation(
  supabase: SupabaseClient,
  id: string
): Promise<void> {
  const { error } = await supabase
    .from("consultations")
    .delete()
    .eq("id", id);

  if (error) {
    throw new Error(`상담 삭제 실패: ${error.message}`);
  }
}
