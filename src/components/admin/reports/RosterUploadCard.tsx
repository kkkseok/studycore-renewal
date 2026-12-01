"use client";

import { useState } from "react";
import { Button } from "@/components/common/Button";
import { useToast } from "@/components/common/Toast";
import { createBrowserClient } from "@/lib/supabase/client";
import { buildRosterFromRows, type RosterBuildResult } from "@/domains/report/calc/roster";
import { applyRosterUpload } from "@/domains/report/service";
import type { ReportDataset, Row } from "@/domains/report/model";
import { ExcelPicker, PreviewStat } from "./ExcelPicker";

type Built = Extract<RosterBuildResult, { ok: true }>;

/** 학생 명부 업로드 → 미리보기 → 반영 (연락처·학교·학년·상태) */
export function RosterUploadCard({
  dataset,
  onSaved,
}: {
  /** 미리보기(이름 일치 수)용. 저장은 DB에서 다시 읽은 데이터에 적용한다 */
  dataset: ReportDataset;
  onSaved: () => void;
}) {
  const { toast } = useToast();
  const [built, setBuilt] = useState<Built | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const handleRows = (rows: Row[]) => {
    setError("");
    const result = buildRosterFromRows(rows);
    if (!result.ok) {
      setBuilt(null);
      setError(result.error);
      return;
    }
    setBuilt(result);
  };

  const names = new Set(dataset.students.map((s) => s.name));
  const withContact = dataset.students.filter((s) => s.profile?.phoneGuardian || s.profile?.phoneStudent).length;
  const matched = built ? built.roster.filter((r) => names.has(r.name)).length : 0;
  const statusEntries = built
    ? Object.entries(built.summary.statusCount).sort((a, b) => b[1] - a[1])
    : [];

  const save = async () => {
    if (!built) return;
    setSaving(true);
    const result = await applyRosterUpload(createBrowserClient(), built.roster);
    setSaving(false);
    if (!result.success) {
      toast(result.error, "error");
      return;
    }
    toast("명부를 반영했습니다.", "success");
    setBuilt(null);
    onSaved();
  };

  return (
    <section className="border border-rule bg-white p-4">
      <h2 className="text-subhead font-bold text-ink">학생 명부</h2>
      <p className="mt-1 text-caption text-muted">
        이름·연락처·보호자 연락처·상태·좌석·성별·생년월일·학년·학교… 순서의 명부 엑셀. 리포트 발송 번호와 학교·학년이 이 명부 기준으로 바뀝니다. 생년월일·주소는 쓰지 않아 저장하지 않습니다.
      </p>
      <p className="mt-2 text-body text-ink">
        지금 명부: 연락처 있는 학생{" "}
        <span className="font-medium tabular-nums">{withContact}명</span>
      </p>
      <div className="mt-3">
        <ExcelPicker label="명부 파일 선택" onRows={handleRows} onError={setError} disabled={saving} />
      </div>
      {error && <p className="mt-2 text-body text-[var(--color-status-error)]">{error}</p>}

      {built && (
        <div className="mt-4 space-y-3">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <PreviewStat value={built.summary.count} label="학생 수" />
            <PreviewStat value={built.summary.withGuardian} label="보호자 번호" />
            <PreviewStat value={built.summary.withStudent} label="학생 번호" />
            <PreviewStat value={built.summary.noPhone} label="연락처 없음" warn={built.summary.noPhone > 0} />
          </div>
          {statusEntries.length > 0 && (
            <p className="text-body text-ink">
              상태 · {statusEntries.map(([k, v]) => `${k} ${v}`).join(" / ")}
            </p>
          )}
          <p className="text-body text-ink">
            출결 기록과 이름이 맞는 학생 <span className="font-medium tabular-nums">{matched}명</span> · 새 학생{" "}
            <span className="font-medium tabular-nums">{built.roster.length - matched}명</span>
          </p>
          <div className="flex gap-2">
            <Button size="sm" onClick={save} disabled={saving}>
              {saving ? "저장 중…" : "반영"}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setBuilt(null)} disabled={saving}>
              취소
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}
