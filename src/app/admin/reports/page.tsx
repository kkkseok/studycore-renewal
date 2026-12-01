"use client";

import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/common/Button";
import { AttendanceUploadCard } from "@/components/admin/reports/AttendanceUploadCard";
import { RosterUploadCard } from "@/components/admin/reports/RosterUploadCard";
import { CheckoutFlagList } from "@/components/admin/reports/CheckoutFlagList";
import { ReportSendCard } from "@/components/admin/reports/ReportSendCard";
import { AccountLinkCard } from "@/components/admin/reports/AccountLinkCard";
import { ymLabel } from "@/components/admin/reports/ExcelPicker";
import { createBrowserClient } from "@/lib/supabase/client";
import { logger } from "@/lib/logger";
import { loadReportDataset } from "@/domains/report/service";
import type { ReportCorrection, ReportDataset } from "@/domains/report/model";

/**
 * 월간 학습 리포트 관리 (Phase 15 단계 2)
 * 출결·명부 엑셀 업로드와 퇴실 미체크 보정. report.studycore.kr 원장 화면과 같은 데이터(rpt_*)를 쓴다.
 */
export default function AdminReportsPage() {
  const [dataset, setDataset] = useState<ReportDataset | null>(null);
  const [corrections, setCorrections] = useState<Record<string, ReportCorrection>>({});
  const [loadError, setLoadError] = useState(false);

  const load = useCallback(async () => {
    setLoadError(false);
    try {
      const r = await loadReportDataset(createBrowserClient());
      setDataset(r.dataset);
      setCorrections(r.corrections);
    } catch (e) {
      logger.exception(e, "admin/reports 리포트 데이터 조회 실패");
      setLoadError(true);
    }
  }, []);

  useEffect(() => {
    void load(); // eslint-disable-line react-hooks/set-state-in-effect -- 첫 진입 조회
  }, [load]);

  // 다른 화면에서 #account-link·#checkout으로 들어오면, 데이터가 그려진 뒤 그 칸으로 이동
  const ready = !!dataset;
  useEffect(() => {
    if (!ready || !window.location.hash) return;
    const t = setTimeout(() => document.querySelector(window.location.hash)?.scrollIntoView(), 300);
    return () => clearTimeout(t);
  }, [ready]);

  const handleCorrectionChanged = (key: string, date: string, c: ReportCorrection | null) => {
    setCorrections((prev) => {
      const next = { ...prev };
      if (c) next[`${key}|${date}`] = c;
      else delete next[`${key}|${date}`];
      return next;
    });
  };

  if (loadError) {
    return (
      <div className="border border-rule bg-white px-4 py-10 text-center">
        <p className="text-body text-ink">리포트 데이터를 불러오지 못했습니다.</p>
        <div className="mt-3">
          <Button size="sm" variant="ghost" onClick={() => void load()}>
            다시 시도
          </Button>
        </div>
      </div>
    );
  }

  if (!dataset) {
    return <p className="border border-rule bg-white px-4 py-10 text-center text-body text-muted">불러오는 중…</p>;
  }

  const withContact = dataset.students.filter((s) => s.profile?.phoneGuardian || s.profile?.phoneStudent).length;

  return (
    <div className="space-y-6">
      <p className="text-body text-ink">
        반영된 월{" "}
        <span className="font-medium">
          {dataset.months.length ? dataset.months.map(ymLabel).join(", ") : "없음"}
        </span>
        <span className="text-muted"> · 연락처 있는 학생 {withContact}명</span>
      </p>

      <div className="grid gap-4 lg:grid-cols-2">
        <AttendanceUploadCard dataset={dataset} onSaved={() => void load()} />
        <RosterUploadCard dataset={dataset} onSaved={() => void load()} />
      </div>

      <CheckoutFlagList
        dataset={dataset}
        corrections={corrections}
        onCorrectionChanged={handleCorrectionChanged}
      />

      <AccountLinkCard />

      <ReportSendCard dataset={dataset} />
    </div>
  );
}
