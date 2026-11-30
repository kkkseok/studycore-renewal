/**
 * Consultation 도메인 - 모델 정의
 *
 * 이 파일에는 타입과 Zod 스키마만 포함합니다.
 * ⚠️ 비즈니스 로직 금지 → service.ts
 * ⚠️ DB 쿼리 금지 → repository.ts
 */

import { z } from "zod";

// 상담 상태
export const ConsultationStatus = {
  NEW: "new",
  CONTACTED: "contacted",
  DONE: "done",
} as const;

export type ConsultationStatusType =
  (typeof ConsultationStatus)[keyof typeof ConsultationStatus];

// 상담 유형
export const ConsultationType = {
  ADMISSION: "admission", // 등록 상담
  TOUR: "tour", // 시설 견학
  PROGRAM: "program", // 프로그램 문의
  ETC: "etc", // 기타
} as const;

export type ConsultationTypeValue =
  (typeof ConsultationType)[keyof typeof ConsultationType];

// 대상 리드가 아닌 사유 (마이그레이션 058 CHECK 제약과 동일한 값)
export const ExcludeReason = {
  GRADE: "grade", // 학년이 대상 밖 (중학생 등)
  REGION: "region", // 지역·통학 불가
  NO_CONTACT: "no_contact", // 연락 안 됨
  OTHER: "other", // 기타
} as const;

export type ExcludeReasonType =
  (typeof ExcludeReason)[keyof typeof ExcludeReason];

const excludeReasonValues = ["grade", "region", "no_contact", "other"] as const;

// ─────────────────────────────────────────────
// 상담 관리(Phase 14) 분류값 — 마이그레이션 059의 CHECK 제약과 같은 값
// ─────────────────────────────────────────────

/** 접수 경로 */
export const intakeChannelValues = ["web", "kakao", "phone", "visit", "dm"] as const;
export type IntakeChannel = (typeof intakeChannelValues)[number];
export const INTAKE_CHANNEL_LABELS: Record<IntakeChannel, string> = {
  web: "홈페이지",
  kakao: "카톡채널",
  phone: "전화",
  visit: "방문",
  dm: "인스타DM",
};

/** 최초 인지 경로(유입) */
export const inflowValues = [
  "ad_instagram",
  "ad_danggeun",
  "ad_naver",
  "naver_search",
  "instagram",
  "referral",
  "signage",
  "returning",
  "other",
  "unknown",
] as const;
export type Inflow = (typeof inflowValues)[number];
export const INFLOW_LABELS: Record<Inflow, string> = {
  ad_instagram: "광고-인스타",
  ad_danggeun: "광고-당근",
  ad_naver: "광고-네이버",
  naver_search: "네이버 검색",
  instagram: "인스타그램",
  referral: "지인 추천",
  signage: "간판·현장",
  returning: "기존 재원·재등록",
  other: "기타",
  unknown: "확인 불가",
};

/** 관심 프로그램 */
export const programValues = ["semester", "summer", "winter", "nsu", "none"] as const;
export type ConsultProgram = (typeof programValues)[number];
export const PROGRAM_LABELS: Record<ConsultProgram, string> = {
  semester: "학기 중",
  summer: "썸머",
  winter: "윈터",
  nsu: "N수",
  none: "해당 없음",
};

/** 주 연락 수단 */
export const contactChannelValues = ["kakao", "phone", "sms", "dm"] as const;
export type ContactChannel = (typeof contactChannelValues)[number];
export const CONTACT_CHANNEL_LABELS: Record<ContactChannel, string> = {
  kakao: "카톡채널",
  phone: "전화",
  sms: "문자",
  dm: "인스타DM",
};

/** 종료 결과 */
export const outcomeValues = ["enrolled", "not_enrolled", "no_contact"] as const;
export type ConsultOutcome = (typeof outcomeValues)[number];
export const OUTCOME_LABELS: Record<ConsultOutcome, string> = {
  enrolled: "등록",
  not_enrolled: "미등록",
  no_contact: "연락 두절",
};

/** 미등록 사유 */
export const notEnrolledReasonValues = [
  "cost",
  "schedule",
  "distance",
  "other_place",
  "student_refused",
  "cancelled",
  "no_response",
  "other",
] as const;
export type NotEnrolledReason = (typeof notEnrolledReasonValues)[number];
export const NOT_ENROLLED_REASON_LABELS: Record<NotEnrolledReason, string> = {
  cost: "비용",
  schedule: "일정",
  distance: "거리·통학",
  other_place: "다른 곳 선택",
  student_refused: "아이 반대",
  cancelled: "접수 후 취소",
  no_response: "상담 후 응답 없음",
  other: "기타",
};

/** 상담 기록 방식 */
export const logMethodValues = ["call", "kakao", "visit", "sms", "memo"] as const;
export type LogMethod = (typeof logMethodValues)[number];
export const LOG_METHOD_LABELS: Record<LogMethod, string> = {
  call: "전화",
  kakao: "카톡",
  visit: "방문",
  sms: "문자",
  memo: "메모",
};

/** 주 연락처가 누구 번호인지 */
export const phoneOwnerValues = ["student", "parent"] as const;
export type PhoneOwner = (typeof phoneOwnerValues)[number];
export const PHONE_OWNER_LABELS: Record<PhoneOwner, string> = {
  student: "학생",
  parent: "학부모",
};

/** 홈페이지 상담 폼의 상담 유형 (consult_type) */
export const CONSULT_TYPE_LABELS: Record<string, string> = {
  admission: "등록 상담",
  tour: "시설 견학",
  program: "프로그램 문의",
  etc: "기타",
};

/** 학년 입력 제안 (자유 입력도 허용 — 웹 신청의 "예비고3" 등과 섞이지 않게 같은 표기를 권한다) */
export const GRADE_SUGGESTIONS = [
  "중1",
  "중2",
  "중3",
  "예비고1",
  "고1",
  "예비고2",
  "고2",
  "예비고3",
  "고3",
  "N수생",
  "기타",
] as const;

/** 목록 탭 */
export const consultationTabValues = ["todo", "active", "closed", "all"] as const;
export type ConsultationTab = (typeof consultationTabValues)[number];

const phoneRegex = /^01[0-9]-?[0-9]{3,4}-?[0-9]{4}$/;
const dateRegex = /^\d{4}-\d{2}-\d{2}$/;
// <input type="datetime-local"> 값 (KST 기준으로 해석)
const dateTimeLocalRegex = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
const optionalPhone = z
  .string()
  .regex(phoneRegex, "올바른 전화번호 형식을 입력해주세요")
  .or(z.literal(""))
  .optional();

/** 오늘 날짜 (KST, YYYY-MM-DD) */
export function todayKST(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(
    new Date()
  );
}

/** 지금 시각 (KST, datetime-local 형식 YYYY-MM-DDTHH:mm) */
export function nowKSTDateTimeLocal(): string {
  const text = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date());
  return text.replace(" ", "T");
}

/**
 * 프로그램·문의일로 시즌 연도 제안
 * - 윈터: 6월 이후 문의면 다음 해 (예: 2026-11 문의 → 윈터 2027)
 * - 썸머: 문의한 해 (9월 이후 문의면 다음 해)
 * - 학기 중·N수: 문의한 해
 */
export function suggestSeasonYear(
  program: ConsultProgram | "" | null | undefined,
  inquiredAt: string
): number | null {
  if (!program || program === "none") return null;
  const [y, m] = inquiredAt.split("-").map(Number);
  if (!y || !m) return null;
  if (program === "winter") return m >= 6 ? y + 1 : y;
  if (program === "summer") return m >= 9 ? y + 1 : y;
  return y;
}

/**
 * 웹 리드의 유입·프로그램 자동 판정 (수동 입력 전의 기본값)
 * - Meta 광고(utm_source 또는 fbclid) → 광고-인스타
 * - 랜딩 slug에 winter/summer와 연도가 있으면 프로그램·시즌
 */
export function deriveLeadClassification(
  source: string | null | undefined,
  utm: Record<string, unknown> | null | undefined
): {
  inflow: Inflow | null;
  program: ConsultProgram | null;
  season_year: number | null;
} {
  const utmSource = String(utm?.utm_source ?? "").toLowerCase();
  const hasFbclid = typeof utm?.fbclid === "string" && utm.fbclid !== "";
  const isAd = !!source && source !== "homepage";
  const inflow: Inflow | null =
    isAd &&
    (["meta", "facebook", "instagram", "fb", "ig"].includes(utmSource) ||
      hasFbclid)
      ? "ad_instagram"
      : null;

  const slug = (source ?? "").toLowerCase();
  const program: ConsultProgram | null = slug.includes("winter")
    ? "winter"
    : slug.includes("summer")
      ? "summer"
      : null;
  const yearMatch = program ? slug.match(/20\d{2}/) : null;

  return {
    inflow,
    program,
    season_year: yearMatch ? Number(yearMatch[0]) : null,
  };
}

// ─────────────────────────────────────────────
// Zod 스키마
// ─────────────────────────────────────────────

// 상담 신청 폼 스키마 (클라이언트 유효성 검사용)
//
// 기본 홈페이지 상담폼(/consult)은 name/phone/school/consultType/message만 전송한다.
// grade/source/utm/marketingConsent는 광고 랜딩페이지 리드(/api/webhook/lead)에서만
// 채워지는 optional 필드이며, 홈페이지 폼 동작에는 영향을 주지 않는다.
export const consultationFormSchema = z.object({
  name: z
    .string()
    .min(2, "이름은 2자 이상 입력해주세요")
    .max(50, "이름은 50자 이하로 입력해주세요"),
  phone: z
    .string()
    .regex(
      /^01[0-9]-?[0-9]{3,4}-?[0-9]{4}$/,
      "올바른 전화번호 형식을 입력해주세요"
    ),
  school: z
    .string()
    .max(100, "학교 및 학년은 100자 이하로 입력해주세요")
    .optional(),
  consultType: z.enum(["admission", "tour", "program", "etc"], {
    message: "상담 유형을 선택해주세요",
  }),
  message: z
    .string()
    .max(1000, "문의 내용은 1000자 이하로 입력해주세요")
    .optional(),
  // ── 광고/캠페인 리드 유입 추적 (랜딩페이지 전용, optional) ──
  grade: z.string().max(20, "학년은 20자 이하로 입력해주세요").optional(),
  source: z.string().max(80).optional(),
  utm: z.record(z.string(), z.unknown()).nullable().optional(),
  marketingConsent: z.boolean().optional(),
});

export type ConsultationFormInput = z.infer<typeof consultationFormSchema>;

// 상담 DB 레코드 스키마
export const consultationSchema = z.object({
  id: z.string().uuid(),
  // 이름 없는 단순 문의(번호만 남은 전화 등)는 NULL (마이그레이션 059)
  name: z.string().nullable(),
  phone: z.string(),
  school: z.string().nullable(),
  grade: z.string().nullable(),
  consult_type: z.string(),
  message: z.string().nullable(),
  status: z.enum(["new", "contacted", "done"]),
  created_at: z.string(),
  // 유입 추적 컬럼 (마이그레이션 056). source/marketing_consent는 NOT NULL DEFAULT.
  source: z.string(),
  utm: z.record(z.string(), z.unknown()).nullable(),
  marketing_consent: z.boolean(),
  // 상담 결과 컬럼 (마이그레이션 058). NULL = 아직 판정하지 않음.
  is_target: z.boolean().nullable(),
  exclude_reason: z.enum(excludeReasonValues).nullable(),
  enrolled: z.boolean().nullable(),
  // 상담 관리 컬럼 (마이그레이션 059)
  inquired_at: z.string(),
  intake_channel: z.enum(intakeChannelValues),
  inflow: z.enum(inflowValues).nullable(),
  program: z.enum(programValues).nullable(),
  season_year: z.number().int().nullable(),
  contact_channel: z.enum(contactChannelValues).nullable(),
  next_action_at: z.string().nullable(),
  next_action_note: z.string().nullable(),
  outcome: z.enum(outcomeValues).nullable(),
  not_enrolled_reason: z.enum(notEnrolledReasonValues).nullable(),
  closed_at: z.string().nullable(),
  student_key: z.string().uuid().nullable(),
  profile_id: z.string().uuid().nullable(),
  created_by: z.string().uuid().nullable(),
  purge_after: z.string().nullable(),
  anonymized_at: z.string().nullable(),
  // 연락처 구분·마지막 연락 (마이그레이션 060)
  phone_owner: z.enum(phoneOwnerValues).nullable(),
  alt_phone: z.string().nullable(),
  last_contact_at: z.string().nullable(),
});

export type Consultation = z.infer<typeof consultationSchema>;

/** 상담 기록 한 줄 */
export interface ConsultationLog {
  id: string;
  consultation_id: string;
  author_id: string | null;
  method: LogMethod;
  content: string;
  /** 실제 상담 일시 (입력 시각 created_at과 다를 수 있음) */
  contacted_at: string;
  created_at: string;
  /** 작성자 이름 (조회 시 조인) */
  author?: { name: string | null } | null;
}

/** 목록 행: 상담 + 마지막 기록 */
export type ConsultationListItem = Consultation & {
  last_log: Pick<ConsultationLog, "content" | "contacted_at" | "method"> | null;
};

/** 같은 사람 후보·이전 이력 표시용 요약 */
export type ConsultationSummary = Pick<
  Consultation,
  | "id"
  | "name"
  | "phone"
  | "alt_phone"
  | "grade"
  | "inquired_at"
  | "status"
  | "outcome"
  | "program"
  | "season_year"
  | "student_key"
  | "profile_id"
>;

/** 연락처가 일치하는 재원생 후보 */
export interface MatchedProfile {
  id: string;
  name: string | null;
  status: string;
}

// 수동 접수 스키마 (스태프가 카톡·전화·방문·DM 문의를 직접 등록)
export const manualIntakeSchema = z.object({
  intakeChannel: z.enum(["kakao", "phone", "visit", "dm"], {
    message: "접수 경로를 선택해주세요",
  }),
  phone: z.string().regex(phoneRegex, "올바른 전화번호 형식을 입력해주세요"),
  /** 주 연락처가 누구 번호인지 ("" = 미확인) */
  phoneOwner: z.enum(phoneOwnerValues).or(z.literal("")).optional(),
  /** 보조 연락처 (주 연락처가 학부모면 학생 번호, 학생이면 학부모 번호) */
  altPhone: optionalPhone,
  name: z.string().max(50, "이름은 50자 이하로 입력해주세요").optional(),
  school: z.string().max(100, "학교는 100자 이하로 입력해주세요").optional(),
  inflow: z.enum(inflowValues).or(z.literal("")).optional(),
  seasonYear: z
    .string()
    .regex(/^(20\d{2})?$/, "시즌 연도를 확인해주세요")
    .optional(),
  summary: z
    .string()
    .min(1, "문의 내용을 한 줄 이상 적어주세요")
    .max(1000, "문의 내용은 1000자 이하로 입력해주세요"),
  inquiredAt: z
    .string()
    .regex(dateRegex, "문의일을 확인해주세요")
    .refine((v) => v <= todayKST(), "문의일은 오늘 이후일 수 없습니다"),
  grade: z.string().max(20, "학년은 20자 이하로 입력해주세요").optional(),
  program: z.enum(programValues).or(z.literal("")).optional(),
});
export type ManualIntakeInput = z.infer<typeof manualIntakeSchema>;

// 상담 기록 추가 스키마 ("기록 + 다음 조치일"을 한 번에 저장)
export const consultationLogSchema = z.object({
  method: z.enum(logMethodValues),
  content: z
    .string()
    .min(1, "기록 내용을 입력해주세요")
    .max(2000, "기록은 2000자 이하로 입력해주세요"),
  nextActionAt: z
    .string()
    .regex(dateRegex, "다음 조치일을 확인해주세요")
    .or(z.literal(""))
    .optional(),
  nextActionNote: z
    .string()
    .max(200, "다음 조치 내용은 200자 이하로 입력해주세요")
    .optional(),
  /** 실제 상담 일시 (datetime-local, KST). 비우면 지금 */
  contactedAt: z
    .string()
    .regex(dateTimeLocalRegex, "상담 일시를 확인해주세요")
    // 서버(RPC)도 5분 넘는 미래 시각을 거부한다
    .refine(
      (v) => new Date(`${v}:00+09:00`).getTime() <= Date.now() + 5 * 60 * 1000,
      "상담 일시는 지금보다 뒤일 수 없습니다"
    )
    .or(z.literal(""))
    .optional(),
});
export type ConsultationLogInput = z.infer<typeof consultationLogSchema>;

// 다음 조치일·내용만 바꾸기 (기록 없이)
export const consultationNextActionSchema = z.object({
  nextActionAt: z
    .string()
    .regex(dateRegex, "다음 조치일을 확인해주세요")
    .or(z.literal("")),
  nextActionNote: z
    .string()
    .max(200, "다음 조치 내용은 200자 이하로 입력해주세요")
    .optional(),
});
export type ConsultationNextActionInput = z.infer<
  typeof consultationNextActionSchema
>;

// 기본정보·분류 수정 스키마 (원장, 부분 업데이트)
export const consultationDetailsSchema = z
  .object({
    name: z.string().max(50).nullable().optional(),
    school: z.string().max(100).nullable().optional(),
    grade: z.string().max(20).nullable().optional(),
    inflow: z.enum(inflowValues).nullable().optional(),
    program: z.enum(programValues).nullable().optional(),
    season_year: z.number().int().min(2020).max(2100).nullable().optional(),
    contact_channel: z.enum(contactChannelValues).nullable().optional(),
    inquired_at: z
      .string()
      .regex(dateRegex)
      .refine((v) => v <= todayKST(), "문의일은 오늘 이후일 수 없습니다")
      .optional(),
    // 주 연락처 정정 (숫자만). 알림톡·중복 방지가 쓰는 값이라 원장만, 감사 로그에 남긴다
    phone: z
      .string()
      .regex(/^01[0-9]{8,9}$/, "주 연락처를 확인해주세요")
      .optional(),
    phone_owner: z.enum(phoneOwnerValues).nullable().optional(),
    alt_phone: z
      .string()
      .regex(/^[0-9]{9,11}$/, "보조 연락처를 확인해주세요")
      .nullable()
      .optional(),
  })
  .strict();
export type ConsultationDetailsInput = z.infer<typeof consultationDetailsSchema>;

// 종료 스키마: 결과 필수, 미등록이면 사유 필수
export const consultationCloseSchema = z
  .object({
    outcome: z.enum(outcomeValues, { message: "종료 결과를 선택해주세요" }),
    notEnrolledReason: z.enum(notEnrolledReasonValues).nullable().optional(),
  })
  .superRefine((v, ctx) => {
    if (v.outcome === "not_enrolled" && !v.notEnrolledReason) {
      ctx.addIssue({ code: "custom", message: "미등록 사유를 선택해주세요" });
    }
    if (v.outcome !== "not_enrolled" && v.notEnrolledReason) {
      ctx.addIssue({
        code: "custom",
        message: "미등록 사유는 미등록일 때만 선택할 수 있습니다",
      });
    }
  });
export type ConsultationCloseInput = z.infer<typeof consultationCloseSchema>;

// 상담 결과 수정 스키마 (어드민, 부분 업데이트).
// 보낸 칸만 바꾼다: 대상 판정(is_target + exclude_reason은 항상 한 묶음)과 등록(enrolled)은
// 서로 독립이라, 한쪽 저장이 다른 쪽 값을 오래된 값으로 덮어쓰지 않는다.
// 대상 아님이면 제외 사유가 있어야 하고, 대상·미판정이면 제외 사유를 비운다
// (마이그레이션 058의 CHECK 제약과 같은 규칙).
export const consultationOutcomeSchema = z
  .object({
    is_target: z.boolean().nullable().optional(),
    exclude_reason: z.enum(excludeReasonValues).nullable().optional(),
    enrolled: z.boolean().nullable().optional(),
  })
  .strict()
  .superRefine((v, ctx) => {
    const hasTarget = v.is_target !== undefined || v.exclude_reason !== undefined;
    if (!hasTarget && v.enrolled === undefined) {
      ctx.addIssue({ code: "custom", message: "변경할 값이 없습니다" });
      return;
    }
    if (!hasTarget) return;
    if (v.is_target === undefined || v.exclude_reason === undefined) {
      ctx.addIssue({
        code: "custom",
        message: "대상 여부와 제외 사유는 함께 저장해야 합니다",
      });
      return;
    }
    if (v.is_target === false && v.exclude_reason === null) {
      ctx.addIssue({ code: "custom", message: "대상 아님 사유를 선택해주세요" });
    }
    if (v.is_target !== false && v.exclude_reason !== null) {
      ctx.addIssue({
        code: "custom",
        message: "제외 사유는 '대상 아님'일 때만 선택할 수 있습니다",
      });
    }
  });

export type ConsultationOutcomeInput = z.infer<typeof consultationOutcomeSchema>;

// 상담 생성용 스키마 (id, status, created_at 제외)
export const createConsultationSchema = consultationFormSchema.transform(
  (data) => {
    const source = data.source || "homepage";
    const utm = data.utm ?? null;
    return {
      name: data.name,
      phone: data.phone.replace(/-/g, ""), // 하이픈 제거
      school: data.school || null,
      grade: data.grade || null,
      consult_type: data.consultType,
      message: data.message || null,
      status: ConsultationStatus.NEW,
      source,
      utm,
      marketing_consent: data.marketingConsent ?? false,
      // 웹 리드의 유입·프로그램 기본값 (원장이 상세에서 고칠 수 있음). 마이그레이션 059 필요
      ...deriveLeadClassification(source, utm),
    };
  }
);

export type CreateConsultationInput = z.infer<typeof createConsultationSchema>;

// ─────────────────────────────────────────────
// API 응답 타입
// ─────────────────────────────────────────────

/** 상담 신청 API 성공 응답 */
export interface ConsultationSuccessResponse {
  success: true;
  message: string;
  consultationId: string;
  /** Meta CAPI Lead 이벤트 ID (브라우저 픽셀에 전달하여 서버-브라우저 이벤트 중복 제거) */
  eventId: string;
}

/** 상담 신청 API 실패 응답 */
export interface ConsultationErrorResponse {
  success: false;
  error: string;
}

/** 상담 신청 API 응답 (Union Type) */
export type ConsultationApiResponse =
  | ConsultationSuccessResponse
  | ConsultationErrorResponse;

/** 서비스 레이어 결과 타입 */
export interface ConsultationServiceResult {
  success: boolean;
  consultation?: Consultation;
  error?: string;
}
