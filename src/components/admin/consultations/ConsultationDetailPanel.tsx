"use client";

import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { ChevronDown, ChevronUp, Trash2, X } from "lucide-react";
import { Badge, Button, FormError } from "@/components/common";
import { useToast } from "@/components/common/Toast";
import { ConfirmModal } from "@/components/admin/ConfirmModal";
import {
  addConsultationLog,
  changeConsultationOutcome,
  closeConsultation,
  deleteConsultation,
  getConsultationContext,
  linkConsultationProfile,
  linkSameStudent,
  reopenConsultation,
  unlinkSameStudent,
  setConsultationNextAction,
  updateConsultationDetails,
} from "@/domains/consultation/service";
import {
  CONSULT_TYPE_LABELS,
  CONTACT_CHANNEL_LABELS,
  GRADE_SUGGESTIONS,
  INFLOW_LABELS,
  INTAKE_CHANNEL_LABELS,
  LOG_METHOD_LABELS,
  NOT_ENROLLED_REASON_LABELS,
  OUTCOME_LABELS,
  PHONE_OWNER_LABELS,
  PROGRAM_LABELS,
  consultationLogSchema,
  contactChannelValues,
  inflowValues,
  logMethodValues,
  notEnrolledReasonValues,
  nowKSTDateTimeLocal,
  outcomeValues,
  phoneOwnerValues,
  programValues,
  todayKST,
  type Consultation,
  type ConsultationDetailsInput,
  type ConsultationLog,
  type ConsultationLogInput,
  type ConsultationSummary,
  type ConsultOutcome,
  type ExcludeReasonType,
  type MatchedProfile,
  type NotEnrolledReason,
} from "@/domains/consultation/model";
import { createBrowserClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";
import { formatPhoneDisplay, formatPhoneInput } from "@/hooks/usePhoneFormat";
import {
  STATUS_BADGE_VARIANT,
  STATUS_LABELS,
  addDays,
  displayName,
  formatLogTime,
  programLabel,
  shortDate,
  stateLabel,
  toKSTDate,
} from "./labels";

// 대상 리드 판정: 선택 하나로 is_target + exclude_reason을 함께 정한다.
// "연락 안 됨"은 종료 결과(연락 두절)로만 입력한다. 이미 그 값인 건에만 선택지로 보인다.
const TARGET_OPTIONS: Array<{ value: string; label: string }> = [
  { value: "", label: "미판정" },
  { value: "target", label: "대상" },
  { value: "grade", label: "아님·학년" },
  { value: "region", label: "아님·지역" },
  { value: "other", label: "아님·기타" },
];

const UTM_LABELS: Record<string, string> = {
  utm_source: "소스",
  utm_medium: "매체",
  utm_campaign: "캠페인",
  utm_content: "광고",
  utm_term: "검색어",
  fbclid: "FB 클릭ID",
  landing_page_id: "랜딩 ID",
  inflow_url: "유입 URL",
  product: "상품",
};

function targetValue(c: Consultation): string {
  if (c.is_target === true) return "target";
  if (c.is_target === false) return c.exclude_reason ?? "other";
  return "";
}

const fieldLabel = "text-caption text-muted";
const selectClass =
  "input-admin cursor-pointer disabled:cursor-not-allowed disabled:bg-stone disabled:text-muted";

interface Props {
  consultation: Consultation;
  /** 원장 권한(종료·판정·연결·삭제·기본정보 수정). 조교는 조회와 기록만 */
  canManage: boolean;
  onChanged: (updated: Consultation) => void;
  onDeleted: (id: string) => void;
  onClose: () => void;
  /** 이전 이력에서 다른 문의를 눌렀을 때 */
  onOpenOther: (id: string) => void;
  /** 저장하지 않은 상담 기록 내용이 있는지 — 페이지가 닫기·다른 문의 열기 전에 묻는 데 쓴다 */
  onLogDraftChange?: (hasDraft: boolean) => void;
}

export function ConsultationDetailPanel({
  consultation: c,
  canManage,
  onChanged,
  onDeleted,
  onClose,
  onOpenOther,
  onLogDraftChange,
}: Props) {
  const supabase = createBrowserClient();
  const { toast } = useToast();

  const [logs, setLogs] = useState<ConsultationLog[]>([]);
  const [related, setRelated] = useState<ConsultationSummary[]>([]);
  const [linkedProfile, setLinkedProfile] = useState<MatchedProfile | null>(null);
  const [profileCandidates, setProfileCandidates] = useState<MatchedProfile[]>([]);
  const [createdByName, setCreatedByName] = useState<string | null>(null);
  const [isLoadingContext, setIsLoadingContext] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [showUtm, setShowUtm] = useState(false);
  const [closeOutcome, setCloseOutcome] = useState<ConsultOutcome | "">("");
  const [closeReason, setCloseReason] = useState<NotEnrolledReason | "">("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  // 재원생·등록 이력과 연결했는데 유입이 다른 값일 때, "기존 재원·재등록"으로 바꿀지 묻는다
  const [suggestReturning, setSuggestReturning] = useState(false);

  // 텍스트 칸은 입력 중에는 로컬 값, 포커스를 벗어날 때 저장
  const [draft, setDraft] = useState({
    name: c.name ?? "",
    school: c.school ?? "",
    grade: c.grade ?? "",
    season_year: c.season_year ? String(c.season_year) : "",
    alt_phone: c.alt_phone ? formatPhoneInput(c.alt_phone) : "",
    phone: formatPhoneInput(c.phone),
  });

  const {
    register,
    handleSubmit,
    reset,
    setValue,
    watch,
    formState: { errors, dirtyFields },
  } = useForm<ConsultationLogInput>({
    resolver: zodResolver(consultationLogSchema),
    defaultValues: {
      method: "call",
      content: "",
      nextActionAt: "",
      nextActionNote: "",
      contactedAt: "",
    },
  });
  const nextActionAt = watch("nextActionAt");
  const nextActionNote = watch("nextActionNote");
  const method = watch("method");
  const hasLogDraft = watch("content").trim() !== "";
  useEffect(() => {
    onLogDraftChange?.(hasLogDraft);
    return () => onLogDraftChange?.(false);
  }, [hasLogDraft, onLogDraftChange]);
  // 새로고침·탭 닫기로 적던 기록이 사라지지 않게 브라우저 확인을 띄운다
  useEffect(() => {
    if (!hasLogDraft) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [hasLogDraft]);

  // 다른 문의로 바뀌면 입력 중이던 값을 비우고 부가 정보를 다시 불러온다
  const loadSeq = useRef(0);
  const loadContext = useCallback(async () => {
    const seq = ++loadSeq.current;
    setIsLoadingContext(true);
    try {
      const ctx = await getConsultationContext(supabase, c);
      if (seq !== loadSeq.current) return;
      setLogs(ctx.logs);
      setRelated(ctx.related);
      setLinkedProfile(ctx.linkedProfile);
      setProfileCandidates(ctx.profileCandidates);
      setCreatedByName(ctx.createdByName);
    } catch {
      if (seq === loadSeq.current) {
        toast({ variant: "error", description: "상담 기록을 불러오지 못했습니다." });
      }
    } finally {
      if (seq === loadSeq.current) setIsLoadingContext(false);
    }
    // c 전체가 아니라 연결·후보 조회에 쓰는 값(묶음 키·재원생·번호)이 바뀔 때만 다시 불러온다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase, c.id, c.student_key, c.profile_id, c.phone, c.alt_phone, toast]);

  useEffect(() => {
    loadContext();
  }, [loadContext]);

  useEffect(() => {
    setDraft({
      name: c.name ?? "",
      school: c.school ?? "",
      grade: c.grade ?? "",
      season_year: c.season_year ? String(c.season_year) : "",
      alt_phone: c.alt_phone ? formatPhoneInput(c.alt_phone) : "",
      phone: formatPhoneInput(c.phone),
    });
    setCreatedByName(null);
    setCloseOutcome("");
    setCloseReason("");
    setShowUtm(false);
    setSuggestReturning(false);
    reset({
      method: c.contact_channel === "kakao" ? "kakao" : "call",
      content: "",
      nextActionAt: c.status === "done" ? "" : (c.next_action_at ?? ""),
      nextActionNote: c.status === "done" ? "" : (c.next_action_note ?? ""),
      contactedAt: nowKSTDateTimeLocal(),
    });
    // 문의가 바뀔 때만 초기화 (같은 문의의 저장 응답으로는 입력 중인 기록을 지우지 않는다)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [c.id]);

  const isClosed = c.status === "done";
  const today = todayKST();

  const saveDetails = async (patch: ConsultationDetailsInput) => {
    setIsSaving(true);
    const result = await updateConsultationDetails(supabase, c.id, patch);
    setIsSaving(false);
    if (result.success && result.consultation) {
      onChanged(result.consultation);
    } else {
      toast({ variant: "error", description: result.error || "저장 실패" });
    }
  };

  const saveTextField = (field: "name" | "school" | "grade") => {
    const value = draft[field].trim();
    if (value === (c[field] ?? "")) return;
    void saveDetails({ [field]: value || null });
  };

  const savePhone = () => {
    const digits = draft.phone.replace(/\D/g, "");
    if (digits === c.phone) return;
    if (!/^01[0-9]{8,9}$/.test(digits)) {
      toast({ variant: "error", description: "주 연락처를 확인해주세요." });
      setDraft((d) => ({ ...d, phone: formatPhoneInput(c.phone) }));
      return;
    }
    void saveDetails({ phone: digits });
  };

  const saveAltPhone = () => {
    const digits = draft.alt_phone.replace(/\D/g, "");
    if (digits === (c.alt_phone ?? "")) return;
    if (digits !== "" && (digits.length < 9 || digits.length > 11)) {
      toast({ variant: "error", description: "보조 연락처를 확인해주세요." });
      setDraft((d) => ({
        ...d,
        alt_phone: c.alt_phone ? formatPhoneInput(c.alt_phone) : "",
      }));
      return;
    }
    void saveDetails({ alt_phone: digits || null });
  };

  // 재원생·등록 이력과 연결한 뒤: 유입이 비어 있으면 "기존 재원·재등록"으로 채우고,
  // 다른 값이 있으면 바꿀지 묻는다 (신규 유입과 따로 집계하기 위함)
  const applyReturningInflow = async (current: Consultation) => {
    if (current.inflow === "returning") return;
    if (current.inflow) {
      setSuggestReturning(true);
      return;
    }
    const result = await updateConsultationDetails(supabase, current.id, {
      inflow: "returning",
    });
    if (result.success && result.consultation) onChanged(result.consultation);
  };

  const saveSeasonYear = () => {
    const value = draft.season_year.trim();
    const year = value === "" ? null : Number(value);
    if (year === c.season_year) return;
    if (year !== null && (!Number.isInteger(year) || year < 2020 || year > 2100)) {
      toast({ variant: "error", description: "시즌 연도를 확인해주세요." });
      setDraft((d) => ({ ...d, season_year: c.season_year ? String(c.season_year) : "" }));
      return;
    }
    void saveDetails({ season_year: year });
  };

  const handleTargetChange = async (value: string) => {
    setIsSaving(true);
    const result = await changeConsultationOutcome(supabase, c.id, {
      is_target: value === "" ? null : value === "target",
      exclude_reason:
        value === "" || value === "target" ? null : (value as ExcludeReasonType),
    });
    setIsSaving(false);
    if (result.success && result.consultation) {
      onChanged(result.consultation);
    } else {
      toast({ variant: "error", description: result.error || "저장 실패" });
    }
  };

  const onSubmitLog = async (values: ConsultationLogInput) => {
    setIsSaving(true);
    // 상담 일시를 손대지 않았으면 패널을 연 시각이 아니라 저장하는 지금으로 기록한다
    const result = await addConsultationLog(supabase, c.id, {
      ...values,
      contactedAt: dirtyFields.contactedAt ? values.contactedAt : "",
    });
    setIsSaving(false);
    if (result.success && result.consultation) {
      const updated = result.consultation;
      toast({ variant: "success", description: "기록을 저장했습니다." });
      reset({
        method: values.method,
        content: "",
        nextActionAt: updated.status === "done" ? "" : (updated.next_action_at ?? ""),
        nextActionNote: updated.status === "done" ? "" : (updated.next_action_note ?? ""),
        contactedAt: nowKSTDateTimeLocal(),
      });
      onChanged(updated);
      void loadContext();
    } else {
      toast({ variant: "error", description: result.error || "기록 저장 실패" });
    }
  };

  // 기록 없이 다음 조치일·내용만 저장
  const handleSaveNextAction = async () => {
    setIsSaving(true);
    const result = await setConsultationNextAction(supabase, c.id, {
      nextActionAt: nextActionAt ?? "",
      nextActionNote: nextActionNote ?? "",
    });
    setIsSaving(false);
    if (result.success && result.consultation) {
      toast({
        variant: "success",
        description: nextActionAt ? "다음 조치일을 저장했습니다." : "다음 조치를 비웠습니다.",
      });
      onChanged(result.consultation);
    } else {
      toast({ variant: "error", description: result.error || "다음 조치 저장 실패" });
    }
  };

  const nextActionChanged =
    (nextActionAt ?? "") !== (c.next_action_at ?? "") ||
    ((nextActionAt ?? "") !== "" &&
      (nextActionNote ?? "").trim() !== (c.next_action_note ?? ""));

  // 종료·종료 취소로 DB의 다음 조치가 비워지면 입력 칸도 맞춘다 (옛 날짜가 다시 저장되지 않게)
  const syncNextAction = (updated: Consultation) => {
    const open = updated.status !== "done";
    setValue("nextActionAt", open ? (updated.next_action_at ?? "") : "");
    setValue("nextActionNote", open ? (updated.next_action_note ?? "") : "");
  };

  const handleClose = async () => {
    if (!closeOutcome) return;
    setIsSaving(true);
    const result = await closeConsultation(
      supabase,
      c.id,
      {
        outcome: closeOutcome,
        notEnrolledReason: closeOutcome === "not_enrolled" ? closeReason || null : null,
      },
      // 이미 종료된 건에 결과만 채우는 경우 원래 종료 시각을 유지
      { keepClosedAt: isClosed ? c.closed_at : null }
    );
    setIsSaving(false);
    if (result.success && result.consultation) {
      toast({
        variant: "success",
        description: isClosed ? "종료 결과를 저장했습니다." : "상담을 종료했습니다.",
      });
      setCloseOutcome("");
      setCloseReason("");
      syncNextAction(result.consultation);
      onChanged(result.consultation);
    } else {
      toast({ variant: "error", description: result.error || "종료 실패" });
    }
  };

  const handleReopen = async () => {
    setIsSaving(true);
    const result = await reopenConsultation(supabase, c);
    setIsSaving(false);
    if (result.success && result.consultation) {
      toast({ variant: "success", description: "종료를 취소했습니다." });
      syncNextAction(result.consultation);
      onChanged(result.consultation);
    } else {
      toast({ variant: "error", description: result.error || "종료 취소 실패" });
    }
  };

  const handleLinkStudent = async (other: ConsultationSummary) => {
    setIsSaving(true);
    const result = await linkSameStudent(supabase, c, other);
    setIsSaving(false);
    if (result.success && result.studentKey) {
      toast({ variant: "success", description: "같은 학생으로 연결했습니다." });
      const updated = { ...c, student_key: result.studentKey };
      onChanged(updated);
      // 이전에 등록했던 학생의 재문의
      if (other.outcome === "enrolled") void applyReturningInflow(updated);
    } else {
      toast({ variant: "error", description: result.error || "연결 실패" });
    }
  };

  // 잘못 묶었을 때(형제 등) 이 문의만 묶음에서 뺀다
  const handleUnlinkStudent = async () => {
    setIsSaving(true);
    const result = await unlinkSameStudent(supabase, c.id);
    setIsSaving(false);
    if (result.success) {
      toast({ variant: "success", description: "같은 학생 연결을 해제했습니다." });
      onChanged({ ...c, student_key: null });
    } else {
      toast({ variant: "error", description: result.error || "연결 해제 실패" });
    }
  };

  const handleLinkProfile = async (profileId: string | null) => {
    setIsSaving(true);
    const result = await linkConsultationProfile(supabase, c.id, profileId);
    setIsSaving(false);
    if (result.success && result.consultation) {
      toast({
        variant: "success",
        description: profileId ? "재원생과 연결했습니다." : "재원생 연결을 해제했습니다.",
      });
      onChanged(result.consultation);
      if (profileId) void applyReturningInflow(result.consultation);
    } else {
      toast({ variant: "error", description: result.error || "연결 실패" });
    }
  };

  const handleDelete = async () => {
    setIsSaving(true);
    const result = await deleteConsultation(supabase, c.id);
    setIsSaving(false);
    setConfirmDelete(false);
    if (result.success) {
      toast({ variant: "success", description: "삭제되었습니다." });
      onDeleted(c.id);
    } else {
      toast({ variant: "error", description: result.error || "삭제 실패" });
    }
  };

  const utmEntries = Object.entries(c.utm ?? {})
    .filter(([, v]) => v !== null && v !== undefined && v !== "")
    .map(([k, v]) => ({ label: UTM_LABELS[k] ?? k, value: String(v) }));

  const targetOptions =
    c.exclude_reason === "no_contact"
      ? [...TARGET_OPTIONS, { value: "no_contact", label: "아님·연락 안 됨" }]
      : TARGET_OPTIONS;

  return (
    <aside
      className="border border-rule bg-white"
      aria-label={`${displayName(c.name)} 상담 상세`}
    >
      {/* 머리 */}
      <div className="flex items-start justify-between gap-3 border-b border-rule px-4 py-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h2 className="text-subhead font-medium text-ink truncate">
              {displayName(c.name)}
            </h2>
            <Badge variant={STATUS_BADGE_VARIANT[c.status]}>
              {isClosed && c.outcome ? OUTCOME_LABELS[c.outcome] : STATUS_LABELS[c.status]}
            </Badge>
          </div>
          <a
            href={`tel:${c.phone}`}
            className="text-body text-navy hover:text-teal transition-colors duration-200 cursor-pointer"
          >
            {formatPhoneDisplay(c.phone)}
          </a>
          {c.phone_owner && (
            <span className="ml-1.5 text-caption text-muted">
              {PHONE_OWNER_LABELS[c.phone_owner]}
            </span>
          )}
          {c.alt_phone && (
            <p className="text-secondary text-ink">
              <a
                href={`tel:${c.alt_phone}`}
                className="text-navy hover:text-teal transition-colors duration-200 cursor-pointer"
              >
                {formatPhoneDisplay(c.alt_phone)}
              </a>
              <span className="ml-1.5 text-caption text-muted">
                {c.phone_owner === "parent"
                  ? "학생"
                  : c.phone_owner === "student"
                    ? "학부모"
                    : "보조 연락처"}
              </span>
            </p>
          )}
          <p className="text-caption text-muted">
            {INTAKE_CHANNEL_LABELS[c.intake_channel]} 접수 · 문의일 {c.inquired_at}
            {createdByName ? ` · 접수자 ${createdByName}` : ""}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="상세 닫기"
          className="shrink-0 text-muted hover:text-ink transition-colors duration-200 cursor-pointer"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* 순서: 이전 이력 → 문의 내용 → 상담 기록(주 작업) → 기본정보·분류 → 종료 */}
      <div className="px-4 divide-y divide-rule [&>*]:py-4">
        {/* 재원 여부·이전 이력 */}
        {(linkedProfile || profileCandidates.length > 0 || related.length > 0) && (
          <section className="space-y-2">
            <p className={fieldLabel}>이전 이력 · 재원 여부</p>

            {linkedProfile && (
              <div className="flex items-center justify-between gap-2 bg-stone px-3 py-2">
                <span className="text-body text-ink">
                  재원생{" "}
                  <Link
                    href={`/admin/members/${linkedProfile.id}`}
                    className="text-navy underline hover:text-teal transition-colors duration-200 cursor-pointer"
                  >
                    {displayName(linkedProfile.name)}
                  </Link>
                  와 연결됨
                </span>
                {canManage && (
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={() => handleLinkProfile(null)}
                    className="text-caption text-muted hover:text-ink transition-colors duration-200 cursor-pointer disabled:opacity-50"
                  >
                    연결 해제
                  </button>
                )}
              </div>
            )}

            {profileCandidates.map((p) => (
              <div
                key={p.id}
                className="flex items-center justify-between gap-2 bg-stone px-3 py-2"
              >
                <span className="text-body text-ink">
                  같은 번호의 재원생: {displayName(p.name)}
                  {p.status !== "active" && (
                    <span className="text-caption text-muted"> ({p.status})</span>
                  )}
                </span>
                {canManage && (
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={() => handleLinkProfile(p.id)}
                    className="text-caption text-navy hover:text-teal transition-colors duration-200 cursor-pointer disabled:opacity-50"
                  >
                    이 재원생과 연결
                  </button>
                )}
              </div>
            ))}

            {related.map((r) => {
              const linked = !!c.student_key && r.student_key === c.student_key;
              return (
                <div
                  key={r.id}
                  className="flex items-center justify-between gap-2 border border-rule px-3 py-2"
                >
                  <button
                    type="button"
                    onClick={() => onOpenOther(r.id)}
                    className="min-w-0 text-left cursor-pointer group"
                  >
                    <span className="block text-body text-ink truncate group-hover:text-teal transition-colors duration-200">
                      {r.inquired_at} · {displayName(r.name)}
                      {r.grade ? ` (${r.grade})` : ""}
                    </span>
                    <span className="block text-caption text-muted">
                      {programLabel(r.program, r.season_year)} ·{" "}
                      {stateLabel(r.status, r.outcome)}
                    </span>
                  </button>
                  {linked ? (
                    <span className="flex shrink-0 items-center gap-2">
                      <Badge variant="info" size="sm">
                        같은 학생
                      </Badge>
                      {canManage && (
                        <button
                          type="button"
                          disabled={isSaving}
                          onClick={handleUnlinkStudent}
                          className="text-caption text-muted hover:text-ink transition-colors duration-200 cursor-pointer disabled:opacity-50"
                        >
                          해제
                        </button>
                      )}
                    </span>
                  ) : (
                    canManage && (
                      <button
                        type="button"
                        disabled={isSaving}
                        onClick={() => handleLinkStudent(r)}
                        className="shrink-0 text-caption text-navy hover:text-teal transition-colors duration-200 cursor-pointer disabled:opacity-50"
                      >
                        같은 학생으로 연결
                      </button>
                    )
                  )}
                </div>
              );
            })}
            {related.some((r) => r.student_key !== c.student_key || !c.student_key) && (
              <p className="text-caption text-muted">
                번호가 같아도 형제일 수 있습니다. 같은 학생일 때만 연결하세요.
              </p>
            )}
          </section>
        )}

        {/* 문의 내용·유입 상세 */}
        {(c.message || utmEntries.length > 0 || c.intake_channel === "web") && (
          <section className="space-y-2">
            {c.intake_channel === "web" && (
              <div>
                <p className={fieldLabel}>신청 유형 (홈페이지 폼)</p>
                <p className="text-body text-ink">
                  {CONSULT_TYPE_LABELS[c.consult_type] ?? c.consult_type}
                </p>
              </div>
            )}
            {c.message && (
              <div>
                <p className={fieldLabel}>문의 내용</p>
                <p className="whitespace-pre-wrap text-body text-ink leading-prose">
                  {c.message}
                </p>
              </div>
            )}
            {utmEntries.length > 0 && (
              <div>
                <button
                  type="button"
                  onClick={() => setShowUtm((v) => !v)}
                  aria-expanded={showUtm}
                  className="flex items-center gap-1 text-caption text-muted hover:text-ink transition-colors duration-200 cursor-pointer"
                >
                  광고 유입 상세
                  {showUtm ? (
                    <ChevronUp className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5" />
                  )}
                </button>
                {showUtm && (
                  <dl className="mt-1.5 grid grid-cols-[72px_1fr] gap-x-3 gap-y-1">
                    {utmEntries.map((e) => (
                      <Fragment key={e.label}>
                        <dt className="text-caption text-muted">{e.label}</dt>
                        <dd className="text-caption text-ink break-all">{e.value}</dd>
                      </Fragment>
                    ))}
                    <dt className="text-caption text-muted">마케팅 수신</dt>
                    <dd className="text-caption text-ink">
                      {c.marketing_consent ? "동의" : "미동의"}
                    </dd>
                  </dl>
                )}
              </div>
            )}
          </section>
        )}

        {/* 상담 기록 */}
        <section className="space-y-2">
          <p className={fieldLabel}>상담 기록</p>
          {isLoadingContext ? (
            <p className="text-body text-muted">불러오는 중...</p>
          ) : logs.length === 0 ? (
            <p className="text-body text-muted">아직 기록이 없습니다.</p>
          ) : (
            <ol className="space-y-2">
              {logs.map((log) => (
                <li key={log.id} className="border-l-2 border-rule pl-3">
                  <p className="text-caption text-muted">
                    {formatLogTime(log.contacted_at)} · {LOG_METHOD_LABELS[log.method]}
                    {log.author?.name ? ` · ${log.author.name}` : ""}
                  </p>
                  <p className="whitespace-pre-wrap text-body text-ink leading-prose">
                    {log.content}
                  </p>
                </li>
              ))}
            </ol>
          )}

          <form onSubmit={handleSubmit(onSubmitLog)} className="space-y-2 pt-1" noValidate>
            <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="기록 방식">
              {logMethodValues.map((m) => (
                <button
                  key={m}
                  type="button"
                  role="radio"
                  aria-checked={method === m}
                  onClick={() => setValue("method", m)}
                  className={`border px-2.5 py-1 text-caption cursor-pointer transition-colors duration-200 ${
                    method === m
                      ? "border-navy bg-navy text-white"
                      : "border-rule text-muted hover:border-navy hover:text-ink"
                  }`}
                >
                  {LOG_METHOD_LABELS[m]}
                </button>
              ))}
            </div>
            <textarea
              {...register("content")}
              rows={3}
              placeholder="상담 내용을 적어 주세요. 학부모가 쓴 표현 그대로 적으면 좋습니다."
              className={cn("input-admin resize-y", errors.content && "border-red-500")}
            />
            <FormError message={errors.content?.message} />

            <div className="flex flex-wrap items-center gap-1.5">
              <label className="text-caption text-muted" htmlFor="contacted-at">
                상담 일시
              </label>
              <input
                id="contacted-at"
                type="datetime-local"
                {...register("contactedAt")}
                max={nowKSTDateTimeLocal()}
                className={cn(
                  "input-admin w-auto cursor-pointer",
                  errors.contactedAt && "border-red-500"
                )}
              />
              <span className="text-caption text-muted">
                나중에 몰아서 적을 때는 실제 통화한 때로 바꿔 주세요.
              </span>
            </div>
            <FormError message={errors.contactedAt?.message} />
            {method === "memo" && c.status === "new" && (
              <p className="text-caption text-muted">
                메모는 연락으로 세지 않습니다. 상태는 신규로 남습니다.
              </p>
            )}

            {!isClosed && (
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <label className="text-caption text-muted" htmlFor="next-action-at">
                    다음 조치일
                  </label>
                  <input
                    id="next-action-at"
                    type="date"
                    {...register("nextActionAt")}
                    className="input-admin w-auto cursor-pointer"
                  />
                  {[
                    { label: "내일", days: 1 },
                    { label: "3일 뒤", days: 3 },
                    { label: "1주 뒤", days: 7 },
                  ].map((q) => (
                    <button
                      key={q.days}
                      type="button"
                      onClick={() => setValue("nextActionAt", addDays(today, q.days))}
                      className="border border-rule px-2 py-1 text-caption text-muted hover:border-navy hover:text-ink transition-colors duration-200 cursor-pointer"
                    >
                      {q.label}
                    </button>
                  ))}
                  {nextActionAt && (
                    <button
                      type="button"
                      onClick={() => {
                        setValue("nextActionAt", "");
                        setValue("nextActionNote", "");
                      }}
                      className="text-caption text-muted hover:text-ink transition-colors duration-200 cursor-pointer"
                    >
                      비우기
                    </button>
                  )}
                </div>
                {nextActionAt && (
                  <input
                    {...register("nextActionNote")}
                    placeholder="다음에 할 일 (예: 방문 일정 확인 전화)"
                    maxLength={200}
                    className="input-admin"
                  />
                )}
                <FormError
                  message={errors.nextActionAt?.message || errors.nextActionNote?.message}
                />
              </div>
            )}

            {!isClosed && !nextActionAt && (
              <p className="text-caption text-muted">
                다음 조치일을 비워 두면 &ldquo;할 일&rdquo;에 계속 남습니다. 더 연락할 일이 없으면
                아래에서 종료하세요.
              </p>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <Button type="submit" size="sm" isLoading={isSaving}>
                {isClosed ? "기록 저장" : "기록 + 다음 조치 저장"}
              </Button>
              {!isClosed && nextActionChanged && (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  isLoading={isSaving}
                  onClick={handleSaveNextAction}
                >
                  조치일만 저장
                </Button>
              )}
            </div>
          </form>
        </section>

        {/* 기본정보·분류 */}
        <section className="grid grid-cols-2 gap-x-3 gap-y-3">
          <p className={`${fieldLabel} col-span-2`}>
            기본정보 · 분류
            {canManage ? " (바꾸면 바로 저장됩니다)" : " (수정은 원장님이 합니다)"}
          </p>
          <label className="block">
            <span className={fieldLabel}>주 연락처</span>
            <input
              className="input-admin disabled:bg-stone disabled:text-muted"
              inputMode="numeric"
              value={draft.phone}
              disabled={!canManage}
              onChange={(e) =>
                setDraft((d) => ({ ...d, phone: formatPhoneInput(e.target.value) }))
              }
              onBlur={savePhone}
            />
          </label>
          <label className="block">
            <span className={fieldLabel}>문의일</span>
            <input
              type="date"
              className="input-admin cursor-pointer disabled:cursor-not-allowed disabled:bg-stone disabled:text-muted"
              value={c.inquired_at}
              max={today}
              disabled={!canManage || isSaving}
              onChange={(e) => {
                const value = e.target.value;
                if (!value) return;
                if (value > today) {
                  toast({ variant: "error", description: "문의일은 오늘 이후일 수 없습니다." });
                  return;
                }
                void saveDetails({ inquired_at: value });
              }}
            />
          </label>
          <label className="block">
            <span className={fieldLabel}>주 연락처는 누구 번호</span>
            <select
              className={selectClass}
              value={c.phone_owner ?? ""}
              disabled={!canManage || isSaving}
              onChange={(e) =>
                saveDetails({
                  phone_owner: (e.target.value || null) as Consultation["phone_owner"],
                })
              }
            >
              <option value="">미확인</option>
              {phoneOwnerValues.map((v) => (
                <option key={v} value={v}>
                  {PHONE_OWNER_LABELS[v]}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className={fieldLabel}>
              {c.phone_owner === "parent"
                ? "학생 연락처"
                : c.phone_owner === "student"
                  ? "학부모 연락처"
                  : "보조 연락처"}
            </span>
            <input
              className="input-admin disabled:bg-stone disabled:text-muted"
              inputMode="numeric"
              value={draft.alt_phone}
              disabled={!canManage}
              placeholder="010-0000-0000"
              onChange={(e) =>
                setDraft((d) => ({ ...d, alt_phone: formatPhoneInput(e.target.value) }))
              }
              onBlur={saveAltPhone}
            />
          </label>
          <label className="block">
            <span className={fieldLabel}>학생 이름</span>
            <input
              className="input-admin disabled:bg-stone disabled:text-muted"
              value={draft.name}
              disabled={!canManage}
              placeholder="이름 미상"
              maxLength={50}
              onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
              onBlur={() => saveTextField("name")}
            />
          </label>
          <label className="block">
            <span className={fieldLabel}>학년</span>
            <input
              className="input-admin disabled:bg-stone disabled:text-muted"
              value={draft.grade}
              disabled={!canManage}
              placeholder="예: 고1"
              list="consult-grade-options"
              maxLength={20}
              onChange={(e) => setDraft((d) => ({ ...d, grade: e.target.value }))}
              onBlur={() => saveTextField("grade")}
            />
            <datalist id="consult-grade-options">
              {GRADE_SUGGESTIONS.map((g) => (
                <option key={g} value={g} />
              ))}
            </datalist>
          </label>
          <label className="block">
            <span className={fieldLabel}>학교</span>
            <input
              className="input-admin disabled:bg-stone disabled:text-muted"
              value={draft.school}
              disabled={!canManage}
              maxLength={100}
              onChange={(e) => setDraft((d) => ({ ...d, school: e.target.value }))}
              onBlur={() => saveTextField("school")}
            />
          </label>
          <label className="block">
            <span className={fieldLabel}>유입 (처음 알게 된 경로)</span>
            <select
              className={selectClass}
              value={c.inflow ?? ""}
              disabled={!canManage || isSaving}
              onChange={(e) =>
                saveDetails({
                  inflow: (e.target.value || null) as Consultation["inflow"],
                })
              }
            >
              <option value="">미확인</option>
              {inflowValues.map((v) => (
                <option key={v} value={v}>
                  {INFLOW_LABELS[v]}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className={fieldLabel}>관심 프로그램</span>
            <select
              className={selectClass}
              value={c.program ?? ""}
              disabled={!canManage || isSaving}
              onChange={(e) =>
                saveDetails({
                  program: (e.target.value || null) as Consultation["program"],
                })
              }
            >
              <option value="">미확인</option>
              {programValues.map((v) => (
                <option key={v} value={v}>
                  {PROGRAM_LABELS[v]}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className={fieldLabel}>시즌 연도</span>
            <input
              className="input-admin disabled:bg-stone disabled:text-muted"
              inputMode="numeric"
              value={draft.season_year}
              disabled={!canManage}
              placeholder="예: 2027"
              maxLength={4}
              onChange={(e) =>
                setDraft((d) => ({
                  ...d,
                  season_year: e.target.value.replace(/\D/g, ""),
                }))
              }
              onBlur={saveSeasonYear}
            />
          </label>
          <label className="block">
            <span className={fieldLabel}>주 연락 수단</span>
            <select
              className={selectClass}
              value={c.contact_channel ?? ""}
              disabled={!canManage || isSaving}
              onChange={(e) =>
                saveDetails({
                  contact_channel: (e.target.value ||
                    null) as Consultation["contact_channel"],
                })
              }
            >
              <option value="">미확인</option>
              {contactChannelValues.map((v) => (
                <option key={v} value={v}>
                  {CONTACT_CHANNEL_LABELS[v]}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className={fieldLabel}>대상 리드 판정</span>
            <select
              className={selectClass}
              aria-label="대상 리드 판정"
              value={targetValue(c)}
              disabled={!canManage || isSaving}
              onChange={(e) => handleTargetChange(e.target.value)}
            >
              {targetOptions.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
        </section>

        {suggestReturning && c.inflow && c.inflow !== "returning" && (
          <div className="flex flex-wrap items-center justify-between gap-2 bg-stone px-3 py-2">
            <p className="text-caption text-ink">
              재원·등록 이력이 있는 학생입니다. 유입을 &ldquo;기존 재원·재등록&rdquo;으로 바꿀까요?
              (지금: {INFLOW_LABELS[c.inflow]})
            </p>
            <span className="flex gap-3">
              <button
                type="button"
                disabled={isSaving}
                onClick={() => {
                  setSuggestReturning(false);
                  void saveDetails({ inflow: "returning" });
                }}
                className="text-caption text-navy hover:text-teal transition-colors duration-200 cursor-pointer disabled:opacity-50"
              >
                바꾸기
              </button>
              <button
                type="button"
                onClick={() => setSuggestReturning(false)}
                className="text-caption text-muted hover:text-ink transition-colors duration-200 cursor-pointer"
              >
                그대로 두기
              </button>
            </span>
          </div>
        )}

        {/* 종료 */}
        <section className="space-y-2">
          <p className={fieldLabel}>종료</p>
          {isClosed && c.outcome ? (
            <div className="space-y-2">
              <p className="text-body text-ink">
                {OUTCOME_LABELS[c.outcome]}
                {c.not_enrolled_reason &&
                  ` · ${NOT_ENROLLED_REASON_LABELS[c.not_enrolled_reason]}`}
                {c.closed_at && (
                  <span className="text-caption text-muted">
                    {" "}
                    ({shortDate(toKSTDate(c.closed_at))} 종료)
                  </span>
                )}
              </p>
              {c.purge_after && (
                <p className="text-caption text-muted">
                  개인정보 삭제 예정일: {c.purge_after}
                </p>
              )}
              {canManage && (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  isLoading={isSaving}
                  onClick={handleReopen}
                >
                  종료 취소
                </Button>
              )}
            </div>
          ) : canManage ? (
            <div className="space-y-2">
              {isClosed && (
                <p className="text-body text-ink">
                  종료 처리됐지만 결과가 비어 있습니다. 결과를 골라 주세요.
                </p>
              )}
              <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="종료 결과">
                {outcomeValues.map((o) => (
                  <button
                    key={o}
                    type="button"
                    role="radio"
                    aria-checked={closeOutcome === o}
                    onClick={() => {
                      setCloseOutcome(o);
                      if (o !== "not_enrolled") setCloseReason("");
                    }}
                    className={`border px-3 py-1.5 text-body cursor-pointer transition-colors duration-200 ${
                      closeOutcome === o
                        ? "border-navy bg-navy text-white"
                        : "border-rule text-ink hover:border-navy"
                    }`}
                  >
                    {OUTCOME_LABELS[o]}
                  </button>
                ))}
              </div>
              {closeOutcome === "not_enrolled" && (
                <select
                  className={selectClass}
                  aria-label="미등록 사유"
                  value={closeReason}
                  onChange={(e) => setCloseReason(e.target.value as NotEnrolledReason | "")}
                >
                  <option value="">미등록 사유 선택</option>
                  {notEnrolledReasonValues.map((r) => (
                    <option key={r} value={r}>
                      {NOT_ENROLLED_REASON_LABELS[r]}
                    </option>
                  ))}
                </select>
              )}
              {closeOutcome === "no_contact" && (
                <p className="text-caption text-muted">
                  한 번도 통화가 되지 않은 경우입니다. 대상 판정이 &ldquo;아님·연락 안 됨&rdquo;으로
                  함께 기록됩니다. 상담 뒤에 응답이 끊긴 경우는 미등록 · 상담 후 응답 없음을
                  고르세요.
                </p>
              )}
              {closeOutcome && (
                <Button
                  type="button"
                  size="sm"
                  isLoading={isSaving}
                  disabled={closeOutcome === "not_enrolled" && !closeReason}
                  onClick={handleClose}
                >
                  {isClosed
                    ? `결과 저장: ${OUTCOME_LABELS[closeOutcome]}`
                    : `${OUTCOME_LABELS[closeOutcome]}(으)로 종료`}
                </Button>
              )}
            </div>
          ) : (
            <p className="text-caption text-muted">
              {isClosed ? "종료됨 (결과 미입력). " : ""}종료 처리는 원장님이 합니다.
            </p>
          )}
        </section>

        {canManage && (
          <div>
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              className="flex items-center gap-1.5 text-caption text-muted hover:text-[var(--color-status-error)] transition-colors duration-200 cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" />이 문의 삭제
            </button>
          </div>
        )}
      </div>

      <ConfirmModal
        isOpen={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        onConfirm={handleDelete}
        title="상담 문의 삭제"
        description="이 문의와 상담 기록이 모두 삭제됩니다. 이 작업은 되돌릴 수 없습니다."
        confirmText="삭제"
        variant="danger"
        isLoading={isSaving}
      />
    </aside>
  );
}
