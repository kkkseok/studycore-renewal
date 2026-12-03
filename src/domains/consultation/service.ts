/**
 * Consultation 도메인 - 서비스
 *
 * 이 파일에는 비즈니스 로직만 포함합니다.
 * ⚠️ DB 쿼리 금지 → repository.ts 경유
 * ⚠️ 타입/스키마 정의 금지 → model.ts
 */

import { SupabaseClient } from "@supabase/supabase-js";
import { AUDIT_ACTIONS, AUDIT_RESOURCES, createAuditLog } from "@/lib/audit";
import { logger } from "@/lib/logger";
import {
  consultationCloseSchema,
  consultationDetailsSchema,
  consultationFormSchema,
  consultationLogSchema,
  consultationNextActionSchema,
  consultationOutcomeSchema,
  consultationTabValues,
  createConsultationSchema,
  manualIntakeSchema,
  todayKST,
  type Consultation,
  type ConsultationCloseInput,
  type ConsultationDetailsInput,
  type ConsultationFormInput,
  type ConsultationListItem,
  type ConsultationLog,
  type ConsultationLogInput,
  type ConsultationNextActionInput,
  type ConsultationOutcomeInput,
  type ConsultationServiceResult,
  type ConsultationSummary,
  type ConsultationTab,
  type ManualIntakeInput,
  type MatchedProfile,
} from "./model";
import * as consultationRepo from "./repository";

/**
 * 상담 신청 처리
 *
 * 1. 폼 데이터 유효성 검사
 * 2. DB에 상담 신청 저장
 * 3. (deferNotify=false일 때) Edge Function(notify-consult)으로 알림 발송
 *
 * @param options.deferNotify true면 알림 발송을 건너뛴다. 알림톡/SMS Edge Function은
 *   콜드스타트+외부 API로 수 초가 걸려 사용자 응답을 지연시키므로, Route Handler에서
 *   `after()`로 응답 후 `notifyConsultationCreated()`를 직접 호출하기 위한 옵션이다.
 */
export async function submitConsultation(
  supabase: SupabaseClient,
  formData: ConsultationFormInput,
  options?: { deferNotify?: boolean }
): Promise<ConsultationServiceResult> {
  try {
    // 1. 유효성 검사
    const validationResult = consultationFormSchema.safeParse(formData);
    if (!validationResult.success) {
      return {
        success: false,
        error: validationResult.error.issues[0].message,
      };
    }

    // 2. 데이터 변환
    const createData = createConsultationSchema.parse(formData);

    // 3. DB 저장
    const consultation = await consultationRepo.createConsultation(
      supabase,
      createData
    );

    // 4. 알림 발송 (deferNotify면 호출측이 백그라운드로 처리)
    if (!options?.deferNotify) {
      await notifyConsultationCreated(consultation);
    }

    return { success: true, consultation };
  } catch (error) {
    console.error("상담 신청 처리 실패:", error);
    return {
      success: false,
      error:
        error instanceof Error
          ? error.message
          : "상담 신청 처리 중 오류가 발생했습니다",
    };
  }
}

/**
 * 상담 신청 알림 발송 (notify-consult Edge Function — 관리자 알림톡 + 광고 랜딩 신청자 안내 LMS)
 *
 * DB 저장과 분리해 별도 호출 가능. 알림은 사용자 응답을 막을 필요가 없으므로
 * Route Handler에서 `after()`로 응답 후 백그라운드 실행하는 것을 권장한다.
 * 모든 오류를 내부에서 잡아 throw하지 않는다(베스트-에포트 — 신청 자체는 이미 성공).
 */
export async function notifyConsultationCreated(
  consultation: Consultation
): Promise<void> {
  try {
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!supabaseUrl || !serviceRoleKey) return;

    const response = await fetch(`${supabaseUrl}/functions/v1/notify-consult`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${serviceRoleKey}`,
      },
      body: JSON.stringify({
        // 웹 신청은 이름이 필수라 항상 있다 (NULL은 스태프 수동 접수뿐)
        name: consultation.name ?? "",
        phone: consultation.phone,
        // 알림톡 "학교학년" 변수에 학교+학년을 함께 노출
        school:
          [consultation.school, consultation.grade]
            .filter(Boolean)
            .join(" ") || null,
        consultType: consultation.consult_type,
        message: consultation.message,
        // 광고 랜딩 slug면 Edge Function이 신청자에게 안내 LMS를 보낸다 (_shared/lead-guides.ts)
        source: consultation.source,
      }),
    });

    if (!response.ok) {
      const errorData = await response.text();
      console.error("상담 알림 발송 실패:", response.status, errorData);
    }
  } catch (notifyError) {
    // 네트워크 에러 등 — 상담 신청 자체를 실패 처리하지 않음
    console.error("상담 알림 발송 실패:", notifyError);
  }
}

/**
 * 상담 목록 조회 (어드민용)
 */
export async function getConsultationList(
  supabase: SupabaseClient,
  options?: {
    tab?: ConsultationTab;
    search?: string;
    /** 문의일(YYYY-MM-DD) 이후만 — 대시보드 "이번 주 문의"와 같은 조건 */
    inquiredFrom?: string;
    page?: number;
    pageSize?: number;
  }
): Promise<{
  consultations: ConsultationListItem[];
  total: number;
  page: number;
  pageSize: number;
}> {
  const page = options?.page || 1;
  const pageSize = options?.pageSize || 10;
  const offset = (page - 1) * pageSize;

  // 검색어는 PostgREST 필터 문자열에 들어가므로 글자·숫자·공백만 남긴다
  const search = (options?.search ?? "")
    .replace(/[^0-9A-Za-z가-힣ㄱ-ㅎ\s]/g, "")
    .trim();

  const { data, count } = await consultationRepo.getConsultations(supabase, {
    tab: options?.tab ?? "all",
    today: todayKST(),
    search: search || undefined,
    inquiredFrom: options?.inquiredFrom,
    limit: pageSize,
    offset,
  });

  return {
    consultations: data,
    total: count,
    page,
    pageSize,
  };
}

/**
 * 상담 한 건 조회 (없으면 null)
 */
export async function getConsultation(
  supabase: SupabaseClient,
  id: string
): Promise<Consultation | null> {
  return consultationRepo.getConsultationById(supabase, id);
}

/**
 * 탭별 건수 (할 일·진행 중·종료·전체)
 */
export async function getConsultationTabCounts(
  supabase: SupabaseClient
): Promise<Record<ConsultationTab, number>> {
  const today = todayKST();
  const counts = await Promise.all(
    consultationTabValues.map((tab) =>
      consultationRepo.countConsultationsByTab(supabase, tab, today)
    )
  );
  return Object.fromEntries(
    consultationTabValues.map((tab, i) => [tab, counts[i]])
  ) as Record<ConsultationTab, number>;
}

/** 이번 주 월요일(KST) YYYY-MM-DD */
export function weekStartKST(today: string): string {
  const [y, m, d] = today.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  // getUTCDay: 일 0 ~ 토 6 → 월요일까지 거슬러 올라갈 일수
  const back = (date.getUTCDay() + 6) % 7;
  date.setUTCDate(date.getUTCDate() - back);
  return date.toISOString().slice(0, 10);
}

/**
 * 대시보드 상담 요약: 할 일·첫 연락 전·이번 주(월요일부터) 문의·등록
 */
export async function getConsultationDashboardSummary(supabase: SupabaseClient): Promise<{
  todo: number;
  firstContactPending: number;
  weekInquiries: number;
  weekEnrolled: number;
  weekStart: string;
}> {
  const today = todayKST();
  const weekStart = weekStartKST(today);
  // 종료 시각은 timestamptz → 월요일 0시 KST
  const weekStartIso = `${weekStart}T00:00:00+09:00`;
  const [todo, firstContactPending, weekInquiries, weekEnrolled] = await Promise.all([
    consultationRepo.countConsultationsByTab(supabase, "todo", today),
    consultationRepo.countConsultations(supabase, { status: "new" }),
    consultationRepo.countConsultations(supabase, { inquiredFrom: weekStart }),
    consultationRepo.countConsultations(supabase, {
      outcome: "enrolled",
      closedFrom: weekStartIso,
    }),
  ]);
  return { todo, firstContactPending, weekInquiries, weekEnrolled, weekStart };
}

/**
 * 할 일 건수만 (사이드바 배지용)
 */
export async function getConsultationTodoCount(supabase: SupabaseClient): Promise<number> {
  return consultationRepo.countConsultationsByTab(supabase, "todo", todayKST());
}

/** 감사 로그 (실패해도 본 작업을 막지 않음) */
async function audit(
  supabase: SupabaseClient,
  action: (typeof AUDIT_ACTIONS)[keyof typeof AUDIT_ACTIONS],
  resourceId: string,
  changes: Record<string, unknown>
): Promise<void> {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;
  void createAuditLog(supabase, {
    actorId: user.id,
    action,
    resourceType: AUDIT_RESOURCES.CONSULTATION,
    resourceId,
    changes,
  });
}

/** RPC가 던지는 오류 코드 → 화면 문구 */
const RPC_ERROR_TEXT: Record<string, string> = {
  FORBIDDEN: "권한이 없습니다. 다시 로그인해 주세요.",
  NOT_FOUND: "문의를 찾을 수 없습니다. 삭제됐을 수 있습니다.",
  EMPTY_CONTENT: "상담 내용을 입력해주세요.",
  FUTURE_CONTACTED_AT: "상담 일시는 지금보다 뒤일 수 없습니다.",
  CLOSED: "종료된 문의는 다음 조치를 바꿀 수 없습니다.",
};

function failure(error: unknown, fallback: string, context: string) {
  logger.exception(error, context);
  const message = error instanceof Error ? error.message : fallback;
  const code = Object.keys(RPC_ERROR_TEXT).find((key) => message.endsWith(key));
  return {
    success: false as const,
    error: code ? RPC_ERROR_TEXT[code] : message,
  };
}

/** 숫자만 남긴, 완성된(10자리 이상) 번호 목록 (중복 제거) */
function phoneList(...phones: Array<string | null | undefined>): string[] {
  const digits = phones
    .map((p) => (p ?? "").replace(/\D/g, ""))
    .filter((p) => p.length >= 10);
  return [...new Set(digits)];
}

/**
 * 같은 연락처의 기존 문의·재원생 조회 (수동 접수 전 "같은 사람 후보" 표시)
 */
export async function findIntakeCandidates(
  supabase: SupabaseClient,
  phone: string,
  altPhone?: string
): Promise<{ consultations: ConsultationSummary[]; profiles: MatchedProfile[] }> {
  const phones = phoneList(phone, altPhone);
  if (phones.length === 0) return { consultations: [], profiles: [] };
  const [consultations, profiles] = await Promise.all([
    consultationRepo.findConsultationsByPhone(supabase, phones),
    consultationRepo.findStudentProfilesByPhone(supabase, phones),
  ]);
  return { consultations, profiles };
}

/**
 * 수동 접수 (카톡·전화·방문·DM 문의를 스태프가 등록)
 *
 * 문의 요약은 message에 저장한다 (상세 화면의 "문의 내용"). 상담 기록은 실제 연락부터 쌓는다.
 * linkTo가 있으면 그 문의와 같은 학생으로 묶는다(원장만 — 조교는 RLS로 막혀 연결 없이 접수만 된다).
 */
export async function createManualConsultation(
  supabase: SupabaseClient,
  input: ManualIntakeInput,
  options?: { linkTo?: ConsultationSummary }
): Promise<ConsultationServiceResult & { linkError?: string }> {
  const parsed = manualIntakeSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0].message };
  }
  const v = parsed.data;

  try {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return { success: false, error: "로그인이 필요합니다" };

    const consultation = await consultationRepo.insertManualConsultation(
      supabase,
      {
        name: v.name?.trim() || null,
        phone: v.phone.replace(/\D/g, ""),
        phone_owner: v.phoneOwner || null,
        alt_phone: v.altPhone ? v.altPhone.replace(/\D/g, "") : null,
        school: v.school?.trim() || null,
        grade: v.grade?.trim() || null,
        consult_type: "etc",
        message: v.summary.trim(),
        status: "new",
        source: "manual",
        intake_channel: v.intakeChannel,
        contact_channel:
          v.intakeChannel === "visit" ? null : v.intakeChannel,
        inquired_at: v.inquiredAt,
        program: v.program || null,
        season_year: v.program && v.seasonYear ? Number(v.seasonYear) : null,
        inflow: v.inflow || null,
        created_by: user.id,
      }
    );

    void audit(
      supabase,
      AUDIT_ACTIONS.CONSULTATION_MANUAL_CREATE,
      consultation.id,
      { intake_channel: v.intakeChannel }
    );

    let linkError: string | undefined;
    let result = consultation;
    if (options?.linkTo) {
      const link = await linkSameStudent(supabase, consultation, options.linkTo);
      if (!link.success) {
        linkError = link.error;
      } else {
        result = { ...result, student_key: link.studentKey ?? null };
        // 등록했던 학생의 재문의인데 유입을 따로 고르지 않았으면 "기존 재원·재등록"
        // 접수 자체는 끝났으므로 이 보조 갱신이 실패해도 등록 실패로 돌려주지 않는다
        if (options.linkTo.outcome === "enrolled" && !result.inflow) {
          try {
            result = await consultationRepo.updateConsultation(supabase, result.id, {
              inflow: "returning",
            });
          } catch (error) {
            logger.exception(error, "createManualConsultation.returningInflow");
          }
        }
      }
    }

    return { success: true, consultation: result, linkError };
  } catch (error) {
    return failure(error, "문의 등록 중 오류가 발생했습니다", "createManualConsultation");
  }
}

/**
 * 상담 상세에 필요한 부가 정보: 기록, 같은 번호·같은 학생의 다른 문의, 연결된(또는 후보) 재원생
 */
export async function getConsultationContext(
  supabase: SupabaseClient,
  consultation: Consultation
): Promise<{
  logs: ConsultationLog[];
  related: ConsultationSummary[];
  linkedProfile: MatchedProfile | null;
  profileCandidates: MatchedProfile[];
  /** 수동 접수한 스태프 이름 (웹 신청은 null) */
  createdByName: string | null;
}> {
  const phones = phoneList(consultation.phone, consultation.alt_phone);
  const [logs, byPhone, byKey, linkedProfile, profileCandidates, creator] =
    await Promise.all([
      consultationRepo.getConsultationLogs(supabase, consultation.id),
      phones.length > 0
        ? consultationRepo.findConsultationsByPhone(
            supabase,
            phones,
            consultation.id
          )
        : Promise.resolve([] as ConsultationSummary[]),
      consultation.student_key
        ? consultationRepo.findConsultationsByStudentKey(
            supabase,
            consultation.student_key,
            consultation.id
          )
        : Promise.resolve([] as ConsultationSummary[]),
      consultation.profile_id
        ? consultationRepo.getProfileSummary(supabase, consultation.profile_id)
        : Promise.resolve(null),
      consultation.profile_id || phones.length === 0
        ? Promise.resolve([] as MatchedProfile[])
        : consultationRepo.findStudentProfilesByPhone(supabase, phones),
      consultation.created_by
        ? consultationRepo.getProfileSummary(supabase, consultation.created_by)
        : Promise.resolve(null),
    ]);

  // 같은 학생으로 묶인 문의 + 같은 번호의 문의를 합치고 중복 제거
  const seen = new Set<string>();
  const related = [...byKey, ...byPhone].filter((r) => {
    if (seen.has(r.id)) return false;
    seen.add(r.id);
    return true;
  });

  return {
    logs,
    related,
    linkedProfile,
    profileCandidates,
    createdByName: creator?.name ?? null,
  };
}

/**
 * 상담 기록 추가 + 다음 조치일 저장 (원장·조교)
 * 전화·카톡·방문·문자 기록은 신규 건을 연락함으로 바꾼다. 메모는 상태를 바꾸지 않는다
 * (DB 함수 add_consultation_log). 상담 일시는 화면의 KST 값을 그대로 해석한다.
 */
export async function addConsultationLog(
  supabase: SupabaseClient,
  consultationId: string,
  input: ConsultationLogInput
): Promise<ConsultationServiceResult> {
  const parsed = consultationLogSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0].message };
  }
  const v = parsed.data;

  try {
    await consultationRepo.addConsultationLog(supabase, {
      consultationId,
      method: v.method,
      content: v.content.trim(),
      nextActionAt: v.nextActionAt || null,
      nextActionNote: v.nextActionAt ? v.nextActionNote?.trim() || null : null,
      contactedAt: v.contactedAt ? `${v.contactedAt}:00+09:00` : null,
    });
    const consultation = await consultationRepo.getConsultationById(
      supabase,
      consultationId
    );
    return { success: true, consultation: consultation ?? undefined };
  } catch (error) {
    return failure(error, "상담 기록 저장 중 오류가 발생했습니다", "addConsultationLog");
  }
}

/**
 * 다음 조치일·내용만 바꾸기 (원장·조교, 기록 없이). 날짜를 비우면 조치를 지운다.
 */
export async function setConsultationNextAction(
  supabase: SupabaseClient,
  consultationId: string,
  input: ConsultationNextActionInput
): Promise<ConsultationServiceResult> {
  const parsed = consultationNextActionSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0].message };
  }
  const v = parsed.data;

  try {
    await consultationRepo.setConsultationNextAction(
      supabase,
      consultationId,
      v.nextActionAt || null,
      v.nextActionAt ? v.nextActionNote?.trim() || null : null
    );
    const consultation = await consultationRepo.getConsultationById(
      supabase,
      consultationId
    );
    return { success: true, consultation: consultation ?? undefined };
  } catch (error) {
    return failure(error, "다음 조치 저장 중 오류가 발생했습니다", "setConsultationNextAction");
  }
}

/**
 * 기본정보·분류 수정 (원장)
 */
export async function updateConsultationDetails(
  supabase: SupabaseClient,
  consultationId: string,
  input: ConsultationDetailsInput
): Promise<ConsultationServiceResult> {
  const parsed = consultationDetailsSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0].message };
  }
  if (Object.keys(parsed.data).length === 0) {
    return { success: false, error: "변경할 값이 없습니다" };
  }

  try {
    const consultation = await consultationRepo.updateConsultation(
      supabase,
      consultationId,
      parsed.data
    );
    void audit(supabase, AUDIT_ACTIONS.CONSULTATION_DETAILS_UPDATE, consultationId, {
      fields: Object.keys(parsed.data),
    });
    return { success: true, consultation };
  } catch (error) {
    return failure(error, "상담 정보 저장 중 오류가 발생했습니다", "updateConsultationDetails");
  }
}

/**
 * 상담 종료 (원장) — 결과 하나로 status·enrolled·대상 판정을 함께 맞춘다
 *
 * - 등록:     enrolled=true
 * - 미등록:   enrolled=false, 대상 판정은 건드리지 않음 (미등록 ≠ 대상 아님)
 * - 연락 두절: enrolled=false, is_target=false, exclude_reason='no_contact'
 *             (광고 집계의 "대상 아님·연락 안 됨" 정의 유지)
 * 미등록·연락 두절은 종료일 + 1년 뒤를 개인정보 삭제 예정일로 둔다.
 */
export async function closeConsultation(
  supabase: SupabaseClient,
  consultationId: string,
  input: ConsultationCloseInput,
  options?: {
    /** 이미 종료된 건에 결과만 채울 때: 원래 종료 시각을 유지 */
    keepClosedAt?: string | null;
  }
): Promise<ConsultationServiceResult> {
  const parsed = consultationCloseSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0].message };
  }
  const { outcome, notEnrolledReason } = parsed.data;

  // 삭제 예정일은 종료일 + 1년. 과거에 종료된 건에 결과만 채울 때는 원래 종료일 기준
  const closedDate = options?.keepClosedAt
    ? new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(
        new Date(options.keepClosedAt)
      )
    : todayKST();
  const [y, m, d] = closedDate.split("-").map(Number);
  const purgeAfter = `${y + 1}-${String(m).padStart(2, "0")}-${String(
    // 2/29 → 다음 해 2/28
    m === 2 && d === 29 ? 28 : d
  ).padStart(2, "0")}`;

  const patch: Record<string, unknown> = {
    status: "done",
    outcome,
    not_enrolled_reason: outcome === "not_enrolled" ? notEnrolledReason : null,
    enrolled: outcome === "enrolled",
    closed_at: options?.keepClosedAt ?? new Date().toISOString(),
    next_action_at: null,
    next_action_note: null,
    purge_after: outcome === "enrolled" ? null : purgeAfter,
  };
  if (outcome === "no_contact") {
    patch.is_target = false;
    patch.exclude_reason = "no_contact";
  }

  try {
    const consultation = await consultationRepo.updateConsultation(
      supabase,
      consultationId,
      patch
    );
    void audit(supabase, AUDIT_ACTIONS.CONSULTATION_CLOSE, consultationId, {
      outcome,
      not_enrolled_reason: patch.not_enrolled_reason,
    });
    return { success: true, consultation };
  } catch (error) {
    return failure(error, "상담 종료 중 오류가 발생했습니다", "closeConsultation");
  }
}

/**
 * 종료 취소 (원장) — 다시 "연락함"으로. 결과·등록 값을 비운다.
 * 연락 두절로 채웠던 대상 판정(아님·연락 안 됨)도 미판정으로 되돌린다.
 */
export async function reopenConsultation(
  supabase: SupabaseClient,
  consultation: Consultation
): Promise<ConsultationServiceResult> {
  const patch: Record<string, unknown> = {
    status: "contacted",
    outcome: null,
    not_enrolled_reason: null,
    enrolled: null,
    closed_at: null,
    purge_after: null,
  };
  // 연락 두절 종료가 넣은 판정만 되돌린다 (종료 뒤 원장이 따로 바꾼 판정은 유지)
  if (
    consultation.outcome === "no_contact" &&
    consultation.exclude_reason === "no_contact"
  ) {
    patch.is_target = null;
    patch.exclude_reason = null;
  }

  try {
    const updated = await consultationRepo.updateConsultation(
      supabase,
      consultation.id,
      patch
    );
    void audit(supabase, AUDIT_ACTIONS.CONSULTATION_REOPEN, consultation.id, {
      previous_outcome: consultation.outcome,
    });
    return { success: true, consultation: updated };
  } catch (error) {
    return failure(error, "종료 취소 중 오류가 발생했습니다", "reopenConsultation");
  }
}

/**
 * 두 문의를 같은 학생으로 묶기 (원장). 이미 묶음 키가 있으면 그 키를 따른다.
 * 둘이 서로 다른 묶음에 속해 있으면 b의 묶음 전체를 a의 묶음으로 합친다.
 */
export async function linkSameStudent(
  supabase: SupabaseClient,
  a: Pick<Consultation, "id" | "student_key">,
  b: Pick<Consultation, "id" | "student_key">
): Promise<{ success: boolean; studentKey?: string; error?: string }> {
  try {
    const studentKey = a.student_key ?? b.student_key ?? crypto.randomUUID();
    await consultationRepo.setStudentKey(supabase, [a.id, b.id], studentKey);
    if (b.student_key && b.student_key !== studentKey) {
      await consultationRepo.replaceStudentKey(supabase, b.student_key, studentKey);
    }
    void audit(supabase, AUDIT_ACTIONS.CONSULTATION_LINK, a.id, {
      linked_consultation: b.id,
    });
    return { success: true, studentKey };
  } catch (error) {
    return failure(error, "같은 학생 연결 중 오류가 발생했습니다", "linkSameStudent");
  }
}

/**
 * 같은 학생 묶음에서 이 문의만 빼기 (원장). 형제를 잘못 묶었을 때 쓴다.
 */
export async function unlinkSameStudent(
  supabase: SupabaseClient,
  consultationId: string
): Promise<{ success: boolean; error?: string }> {
  try {
    await consultationRepo.setStudentKey(supabase, [consultationId], null);
    void audit(supabase, AUDIT_ACTIONS.CONSULTATION_LINK, consultationId, {
      unlinked: true,
    });
    return { success: true };
  } catch (error) {
    return failure(error, "연결 해제 중 오류가 발생했습니다", "unlinkSameStudent");
  }
}

/**
 * 재원생 프로필 연결·해제 (원장). profileId가 null이면 해제.
 */
export async function linkConsultationProfile(
  supabase: SupabaseClient,
  consultationId: string,
  profileId: string | null
): Promise<ConsultationServiceResult> {
  try {
    const consultation = await consultationRepo.updateConsultation(
      supabase,
      consultationId,
      { profile_id: profileId }
    );
    void audit(supabase, AUDIT_ACTIONS.CONSULTATION_LINK, consultationId, {
      profile_id: profileId,
    });
    return { success: true, consultation };
  } catch (error) {
    return failure(error, "재원생 연결 중 오류가 발생했습니다", "linkConsultationProfile");
  }
}

/**
 * 재원생의 등록 전 문의 + 그 기록 (회원 상세에서 재원생 상담 기록과 함께 표시)
 */
export async function getConsultationsForProfile(
  supabase: SupabaseClient,
  profileId: string
): Promise<Array<{ consultation: Consultation; logs: ConsultationLog[] }>> {
  const consultations = await consultationRepo.findConsultationsByProfile(
    supabase,
    profileId
  );
  return Promise.all(
    consultations.map(async (consultation) => ({
      consultation,
      logs: await consultationRepo.getConsultationLogs(supabase, consultation.id),
    }))
  );
}

/**
 * 상담 결과 변경 (어드민용) — 대상 리드 여부·제외 사유·등록 여부
 *
 * 광고 성과를 대상 리드·등록 기준으로 집계하기 위한 값이다.
 * 대상 리드가 아니면 제외 사유가 필요하고, 그 외에는 제외 사유를 비운다.
 */
export async function changeConsultationOutcome(
  supabase: SupabaseClient,
  consultationId: string,
  outcome: ConsultationOutcomeInput
): Promise<ConsultationServiceResult> {
  const parsed = consultationOutcomeSchema.safeParse(outcome);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0].message };
  }

  try {
    const consultation = await consultationRepo.updateConsultationOutcome(
      supabase,
      consultationId,
      parsed.data
    );

    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (user) {
      void createAuditLog(supabase, {
        actorId: user.id,
        action: AUDIT_ACTIONS.CONSULTATION_OUTCOME_UPDATE,
        resourceType: AUDIT_RESOURCES.CONSULTATION,
        resourceId: consultationId,
        changes: parsed.data,
      });
    }

    return { success: true, consultation };
  } catch (error) {
    logger.exception(error, "changeConsultationOutcome");
    return {
      success: false,
      error:
        error instanceof Error
          ? error.message
          : "상담 결과 변경 중 오류가 발생했습니다",
    };
  }
}

/**
 * 상담 삭제 (어드민용)
 */
export async function deleteConsultation(
  supabase: SupabaseClient,
  consultationId: string
): Promise<ConsultationServiceResult> {
  try {
    await consultationRepo.deleteConsultation(supabase, consultationId);
    void audit(supabase, AUDIT_ACTIONS.CONSULTATION_DELETE, consultationId, {});
    return { success: true };
  } catch (error) {
    console.error("상담 삭제 실패:", error);
    return {
      success: false,
      error:
        error instanceof Error
          ? error.message
          : "상담 삭제 중 오류가 발생했습니다",
    };
  }
}
