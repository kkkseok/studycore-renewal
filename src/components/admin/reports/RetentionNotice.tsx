"use client";

import { useMemo, useState } from "react";
import { BaseModal } from "@/components/common/BaseModal";
import { Button } from "@/components/common/Button";
import { useToast } from "@/components/common/Toast";
import { logger } from "@/lib/logger";
import { findExpiredReportStudents, kstToday } from "@/domains/report/service";
import type { ReportDataset } from "@/domains/report/model";

/**
 * 보유 기간 정리 안내 (마지막 출결 후 1년, 2026-12-01 원장 결정)
 * 지울 학생이 있을 때만 한 줄로 보인다 — 평소에는 아무것도 그리지 않아 화면이 늘지 않는다.
 * 지우기는 확인 창(이름·마지막 출결일 목록)을 거치고, 서버가 기간을 다시 계산해 지난 학생만 지운다.
 */
export function RetentionNotice({ dataset, onDone }: { dataset: ReportDataset; onDone: () => void }) {
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const expired = useMemo(() => findExpiredReportStudents(dataset.students, kstToday()), [dataset.students]);

  if (!expired.length) return null;

  const purge = async () => {
    setBusy(true);
    try {
      const res = await fetch("/api/admin/report-purge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ keys: expired.map((s) => s.key) }),
      });
      const r = (await res.json().catch(() => ({}))) as { success?: boolean; deleted?: number; error?: string };
      if (!res.ok || !r.success) {
        toast(r.error || "정리하지 못했습니다.", "error");
        return;
      }
      toast(`${r.deleted}명의 리포트 기록을 지웠습니다.`, "success");
      setOpen(false);
      onDone();
    } catch (e) {
      logger.exception(e, "리포트 기록 정리 요청 실패");
      toast("요청을 보내지 못했습니다.", "error");
    } finally {
      setBusy(false);
    }
  };

  const dateLabel = (d: string) => `${d.slice(0, 4)}년 ${Number(d.slice(5, 7))}월 ${Number(d.slice(8))}일`;

  return (
    <>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border border-rule bg-white px-4 py-3">
        <p className="text-body text-ink">
          마지막 출결 후 1년이 지난 학생 <span className="font-bold tabular-nums">{expired.length}명</span>의 기록이 남아
          있어요.
          <span className="text-caption text-muted"> 개인정보 보유 기간(1년)이 지나 지워야 합니다.</span>
        </p>
        <Button size="sm" variant="ghost" onClick={() => setOpen(true)}>
          정리하기
        </Button>
      </div>

      <BaseModal isOpen={open} onClose={() => !busy && setOpen(false)} maxWidth="md" ariaLabel="1년 지난 기록 정리">
        <div className="bg-white p-5">
          <h3 className="text-subhead font-bold text-ink">{expired.length}명의 기록을 지울까요?</h3>
          <p className="mt-1 text-caption text-muted">
            출결·보정·발송 기록과 리포트 링크가 함께 지워지고, 되돌릴 수 없습니다. 홈페이지 계정은 지우지 않습니다.
          </p>
          <ul className="mt-3 max-h-72 overflow-y-auto border border-rule">
            <li className="grid grid-cols-2 border-b border-rule bg-stone px-3 py-1.5 text-caption text-muted">
              <span>학생</span>
              <span>마지막 출결</span>
            </li>
            {expired.map((s) => (
              <li key={s.key} className="grid grid-cols-2 border-b border-rule px-3 py-2 text-body last:border-b-0">
                <span className="text-ink">
                  {s.name}
                  {s.key.includes("#") && <span className="text-caption text-muted"> (좌석 {s.seat})</span>}
                </span>
                <span className="tabular-nums text-muted">{dateLabel(s.lastDate)}</span>
              </li>
            ))}
          </ul>
          <div className="mt-4 flex justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={() => setOpen(false)} disabled={busy}>
              취소
            </Button>
            <Button size="sm" className="bg-red-600 hover:bg-red-700" onClick={purge} disabled={busy}>
              {busy ? "지우는 중…" : `${expired.length}명 기록 지우기`}
            </Button>
          </div>
        </div>
      </BaseModal>
    </>
  );
}
