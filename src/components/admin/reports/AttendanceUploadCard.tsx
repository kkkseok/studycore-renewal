"use client";

import { useState } from "react";
import { Button } from "@/components/common/Button";
import { ConfirmModal } from "@/components/admin/ConfirmModal";
import { useToast } from "@/components/common/Toast";
import { createBrowserClient } from "@/lib/supabase/client";
import { buildFromRows } from "@/domains/report/calc/ingest";
import { trimMonthStartCarryover, type MonthStartTrim } from "@/domains/report/calc/month-start";
import { applyAttendanceUpload } from "@/domains/report/service";
import type { BuildResult, ReportDataset, Row } from "@/domains/report/model";
import { ExcelPicker, PreviewStat, ymLabel } from "./ExcelPicker";

type Built = Extract<BuildResult, { ok: true }>;

/** "2026-11-01 12:00" → "11월 1일 12시" */
function cutoffLabel(c: string): string {
  return `${Number(c.slice(5, 7))}월 ${Number(c.slice(8, 10))}일 ${Number(c.slice(11, 13))}시`;
}

/** 출결 엑셀 업로드 → 미리보기 → 반영 (대시보드 "출결 엑셀 업로드"와 같은 흐름) */
export function AttendanceUploadCard({
  dataset,
  onSaved,
}: {
  /** 미리보기(새 월/다시 반영 구분)용. 저장은 DB에서 다시 읽은 데이터에 병합한다 */
  dataset: ReportDataset;
  onSaved: () => void;
}) {
  const { toast } = useToast();
  const [built, setBuilt] = useState<Built | null>(null);
  const [trim, setTrim] = useState<MonthStartTrim | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const handleRows = (rows: Row[]) => {
    setError("");
    const trimmed = trimMonthStartCarryover(rows);
    const result = buildFromRows(trimmed.rows);
    if (!result.ok) {
      setBuilt(null);
      setTrim(null);
      setError(result.error);
      return;
    }
    setBuilt(result);
    setTrim(trimmed.cutoff ? trimmed : null);
  };

  const existing = new Set(dataset.months);
  const newMonths = built ? built.summary.months.filter((m) => !existing.has(m)) : [];
  const overMonths = built ? built.summary.months.filter((m) => existing.has(m)) : [];

  const save = async () => {
    if (!built) return;
    setConfirmOpen(false);
    setSaving(true);
    const result = await applyAttendanceUpload(createBrowserClient(), built.dataset);
    setSaving(false);
    if (!result.success) {
      toast(result.error, "error");
      return;
    }
    toast(`${built.summary.months.map(ymLabel).join(", ")} 출결을 반영했습니다.`, "success");
    setBuilt(null);
    onSaved();
  };

  return (
    <section className="border border-rule bg-white p-4">
      <h2 className="text-subhead font-bold text-ink">출결 엑셀</h2>
      <p className="mt-1 text-caption text-muted">
        독서실 입·퇴실 엑셀(세션 집계 또는 입출입 기록)을 올리면 월 단위로 반영합니다. 같은 월을 다시 올리면 그 월이 바뀝니다.
      </p>
      <div className="mt-3">
        <ExcelPicker label="출결 파일 선택" onRows={handleRows} onError={setError} disabled={saving} />
      </div>
      {error && <p className="mt-2 text-body text-[var(--color-status-error)]">{error}</p>}

      {built && (
        <div className="mt-4 space-y-3">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <PreviewStat value={built.summary.months.map(ymLabel).join(", ")} label="월" />
            <PreviewStat value={built.summary.studentCount} label="학생 수" />
            <PreviewStat value={built.summary.rowCount} label="기록 수" />
            <PreviewStat value={built.summary.autoCount} label="퇴실 미체크" warn={built.summary.autoCount > 0} />
          </div>
          {trim?.cutoff && (
            <p className="text-body text-ink">
              <span className="font-medium">월초 정리</span> · {cutoffLabel(trim.cutoff)} 전 기록 {trim.dropped}건은
              전월 자정 이후 기록과 겹쳐 반영하지 않습니다.
              {trim.carried > 0 && ` 그 시각에 공부 중이던 ${trim.carried}명은 ${cutoffLabel(trim.cutoff)} 입장으로 셉니다.`}
            </p>
          )}
          {newMonths.length > 0 && (
            <p className="text-body text-ink">
              <span className="font-medium">새로 추가</span> · {newMonths.map(ymLabel).join(", ")}
            </p>
          )}
          {overMonths.length > 0 && (
            <p className="text-body text-[var(--color-status-warning)]">
              <span className="font-medium">다시 반영</span> · {overMonths.map(ymLabel).join(", ")} — 이 월의 기존 출결이 이 파일로 바뀝니다. 보정 기록은 유지됩니다.
            </p>
          )}
          <div className="flex gap-2">
            <Button
              size="sm"
              onClick={() => (overMonths.length ? setConfirmOpen(true) : save())}
              disabled={saving}
            >
              {saving ? "저장 중…" : overMonths.length ? "다시 반영" : "반영"}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setBuilt(null)} disabled={saving}>
              취소
            </Button>
          </div>
        </div>
      )}

      <ConfirmModal
        isOpen={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        onConfirm={save}
        title="출결을 다시 반영할까요?"
        description={`${overMonths.map(ymLabel).join(", ")} 데이터가 이 파일로 바뀝니다. 보정 기록은 유지됩니다.`}
        confirmText="다시 반영"
      />
    </section>
  );
}
