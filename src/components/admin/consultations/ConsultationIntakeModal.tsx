"use client";

import { useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { BaseModal, Button, FormError } from "@/components/common";
import { useToast } from "@/components/common/Toast";
import {
  createManualConsultation,
  findIntakeCandidates,
} from "@/domains/consultation/service";
import {
  INTAKE_CHANNEL_LABELS,
  PROGRAM_LABELS,
  manualIntakeSchema,
  programValues,
  todayKST,
  type Consultation,
  type ConsultationSummary,
  type ManualIntakeInput,
  type MatchedProfile,
} from "@/domains/consultation/model";
import { createBrowserClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";
import { formatPhoneInput } from "@/hooks/usePhoneFormat";
import { displayName, programLabel, stateLabel } from "./labels";

const MANUAL_CHANNELS = ["phone", "kakao", "visit", "dm"] as const;

interface Props {
  isOpen: boolean;
  /** 원장만 기존 문의와 같은 학생으로 연결할 수 있다 */
  canManage: boolean;
  onClose: () => void;
  onCreated: (consultation: Consultation) => void;
}

export function ConsultationIntakeModal({ isOpen, canManage, onClose, onCreated }: Props) {
  const supabase = createBrowserClient();
  const { toast } = useToast();
  const [isSaving, setIsSaving] = useState(false);
  const [candidates, setCandidates] = useState<ConsultationSummary[]>([]);
  const [profiles, setProfiles] = useState<MatchedProfile[]>([]);
  const [linkToId, setLinkToId] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    setValue,
    watch,
    formState: { errors },
  } = useForm<ManualIntakeInput>({
    resolver: zodResolver(manualIntakeSchema),
    defaultValues: {
      intakeChannel: "phone",
      phone: "",
      name: "",
      summary: "",
      inquiredAt: todayKST(),
      grade: "",
      program: "",
    },
  });
  const channel = watch("intakeChannel");
  const phone = watch("phone");

  // 열 때마다 초기화
  useEffect(() => {
    if (!isOpen) return;
    reset({
      intakeChannel: "phone",
      phone: "",
      name: "",
      summary: "",
      inquiredAt: todayKST(),
      grade: "",
      program: "",
    });
    setCandidates([]);
    setProfiles([]);
    setLinkToId(null);
  }, [isOpen, reset]);

  // 번호가 완성되면 같은 번호의 기존 문의·재원생을 찾는다
  const lookupSeq = useRef(0);
  useEffect(() => {
    const digits = (phone ?? "").replace(/\D/g, "");
    const seq = ++lookupSeq.current;
    if (!isOpen || digits.length < 10) {
      setCandidates([]);
      setProfiles([]);
      setLinkToId(null);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const found = await findIntakeCandidates(supabase, digits);
        if (seq !== lookupSeq.current) return;
        setCandidates(found.consultations);
        setProfiles(found.profiles);
        setLinkToId(null);
      } catch {
        if (seq === lookupSeq.current) {
          toast({ variant: "error", description: "기존 문의를 확인하지 못했습니다." });
        }
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [phone, isOpen, supabase, toast]);

  const onSubmit = async (values: ManualIntakeInput) => {
    setIsSaving(true);
    const linkTo = candidates.find((c) => c.id === linkToId);
    const result = await createManualConsultation(supabase, values, { linkTo });
    setIsSaving(false);
    if (result.success && result.consultation) {
      if (result.linkError) {
        toast({
          variant: "error",
          description: `문의는 등록했지만 연결하지 못했습니다: ${result.linkError}`,
        });
      } else {
        toast({ variant: "success", description: "문의를 등록했습니다." });
      }
      onCreated(result.consultation);
    } else {
      toast({ variant: "error", description: result.error || "문의 등록 실패" });
    }
  };

  const labelClass = "text-caption text-muted";

  return (
    <BaseModal isOpen={isOpen} onClose={onClose} maxWidth="lg" ariaLabel="문의 추가">
      <form onSubmit={handleSubmit(onSubmit)} className="card-md space-y-4" noValidate>
        <div>
          <h2 className="text-subhead font-medium text-ink">문의 추가</h2>
          <p className="text-caption text-muted">
            전화·카톡·방문·DM으로 온 문의를 기록합니다. 번호와 한 줄 요약만 있어도 됩니다.
          </p>
        </div>

        <div>
          <p className={labelClass}>접수 경로</p>
          <div className="mt-1 flex flex-wrap gap-1.5" role="radiogroup" aria-label="접수 경로">
            {MANUAL_CHANNELS.map((ch) => (
              <button
                key={ch}
                type="button"
                role="radio"
                aria-checked={channel === ch}
                onClick={() => setValue("intakeChannel", ch)}
                className={cn(
                  "border px-3 py-1.5 text-body cursor-pointer transition-colors duration-200",
                  channel === ch
                    ? "border-navy bg-navy text-white"
                    : "border-rule text-ink hover:border-navy"
                )}
              >
                {INTAKE_CHANNEL_LABELS[ch]}
              </button>
            ))}
          </div>
          <FormError message={errors.intakeChannel?.message} />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <label className="block">
            <span className={labelClass}>연락처 *</span>
            <input
              className={cn("input-admin", errors.phone && "border-red-500")}
              inputMode="numeric"
              autoComplete="off"
              placeholder="010-0000-0000"
              value={phone ?? ""}
              onChange={(e) =>
                setValue("phone", formatPhoneInput(e.target.value), {
                  shouldValidate: !!errors.phone,
                })
              }
            />
            <FormError message={errors.phone?.message} />
          </label>
          <label className="block">
            <span className={labelClass}>이름 (모르면 비워 두기)</span>
            <input
              {...register("name")}
              className="input-admin"
              autoComplete="off"
              maxLength={50}
            />
            <FormError message={errors.name?.message} />
          </label>
          <label className="block">
            <span className={labelClass}>학년</span>
            <input
              {...register("grade")}
              className="input-admin"
              placeholder="예: 고1"
              maxLength={20}
            />
            <FormError message={errors.grade?.message} />
          </label>
          <label className="block">
            <span className={labelClass}>관심 프로그램</span>
            <select {...register("program")} className="input-admin cursor-pointer">
              <option value="">미확인</option>
              {programValues.map((p) => (
                <option key={p} value={p}>
                  {PROGRAM_LABELS[p]}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className={labelClass}>문의일</span>
            <input
              type="date"
              {...register("inquiredAt")}
              max={todayKST()}
              className={cn(
                "input-admin cursor-pointer",
                errors.inquiredAt && "border-red-500"
              )}
            />
            <FormError message={errors.inquiredAt?.message} />
          </label>
        </div>

        {(candidates.length > 0 || profiles.length > 0) && (
          <div className="space-y-1.5 bg-stone px-3 py-3">
            <p className="text-body text-ink">같은 번호의 기록이 있습니다.</p>
            {profiles.map((p) => (
              <p key={p.id} className="text-caption text-ink">
                재원생: {displayName(p.name)}
                {p.status !== "active" ? ` (${p.status})` : ""}
              </p>
            ))}
            {candidates.map((c) => (
              <label
                key={c.id}
                className={cn(
                  "flex items-start gap-2 text-caption text-ink",
                  canManage && "cursor-pointer"
                )}
              >
                {canManage && (
                  <input
                    type="checkbox"
                    className="mt-0.5 cursor-pointer"
                    checked={linkToId === c.id}
                    onChange={(e) => setLinkToId(e.target.checked ? c.id : null)}
                  />
                )}
                <span>
                  {c.inquired_at} · {displayName(c.name)}
                  {c.grade ? ` (${c.grade})` : ""} ·{" "}
                  {programLabel(c.program, c.season_year)} ·{" "}
                  {stateLabel(c.status, c.outcome)}
                </span>
              </label>
            ))}
            <p className="text-caption text-muted">
              {canManage
                ? "같은 학생의 문의면 체크해 연결하세요. 형제이거나 다른 학생이면 그대로 두면 새 문의로 등록됩니다."
                : "새 문의로 등록됩니다. 같은 학생인지는 원장님이 확인해 연결합니다."}
            </p>
          </div>
        )}

        <label className="block">
          <span className={labelClass}>문의 내용 *</span>
          <textarea
            {...register("summary")}
            rows={3}
            placeholder="예: 윈터스쿨 비용과 기숙 여부 문의. 저녁 7시 이후 통화 가능."
            className={cn("input-admin resize-y", errors.summary && "border-red-500")}
          />
          <FormError message={errors.summary?.message} />
        </label>

        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" size="sm" onClick={onClose}>
            취소
          </Button>
          <Button type="submit" size="sm" isLoading={isSaving}>
            등록
          </Button>
        </div>
      </form>
    </BaseModal>
  );
}
