"use client";

import { useState } from "react";
import { BaseModal } from "@/components/common/BaseModal";
import { Button } from "@/components/common/Button";
import { useToast } from "@/components/common/Toast";
import { createBrowserClient } from "@/lib/supabase/client";
import { fmtHM, parseEventLog, type ParseEventLogResult } from "@/domains/report/calc/corrections";
import {
  removeCorrection,
  saveCorrection,
  type CheckoutFlag,
} from "@/domains/report/service";
import type { ReportCorrection, ReportDataset } from "@/domains/report/model";

const DOW = ["일", "월", "화", "수", "목", "금", "토"];
export function dateLabel(d: string): string {
  return `${Number(d.slice(5, 7))}월 ${Number(d.slice(8))}일 (${DOW[new Date(d + "T00:00:00").getDay()]})`;
}
function dur(sec: number): string {
  const m = Math.round(sec / 60);
  return m >= 60 ? `${Math.floor(m / 60)}시간 ${m % 60}분` : `${m}분`;
}
const EVENT_LABEL = { entry: "입장", reentry: "재입장", out: "외출", exit: "강제퇴장" } as const;

/** 기존 보정을 붙여 넣은 형식으로 되돌려 편집할 수 있게 */
function toText(c: ReportCorrection | null): string {
  return c?.events?.map((e) => `${EVENT_LABEL[e.type]}\t${e.clock}`).join("\n") ?? "";
}

/**
 * 퇴실 미체크 하루 보정. 입장·외출·재입장·강제퇴장 기록을 붙여 넣으면 순공부·체류·외출을 다시 계산한다.
 * 저장은 서비스가 같은 텍스트로 다시 계산해서 한다.
 */
export function CorrectionModal({
  flag,
  existing,
  dataset,
  corrections,
  onClose,
  onChanged,
}: {
  flag: CheckoutFlag;
  existing: ReportCorrection | null;
  dataset: ReportDataset;
  corrections: Record<string, ReportCorrection>;
  onClose: () => void;
  onChanged: (key: string, date: string, correction: ReportCorrection | null) => void;
}) {
  const { toast } = useToast();
  const [text, setText] = useState(() => toText(existing));
  const [result, setResult] = useState<ParseEventLogResult | null>(() =>
    existing?.events ? parseEventLog(toText(existing)) : null
  );
  const [busy, setBusy] = useState(false);

  const save = async () => {
    setBusy(true);
    const r = await saveCorrection(createBrowserClient(), dataset, corrections, flag.key, flag.date, text);
    setBusy(false);
    if (!r.success) {
      toast(r.error, "error");
      return;
    }
    onChanged(flag.key, flag.date, r.correction ?? null);
    toast("보정을 저장했습니다.", "success");
    onClose();
  };

  const remove = async () => {
    setBusy(true);
    const r = await removeCorrection(createBrowserClient(), dataset, corrections, flag.key, flag.date);
    setBusy(false);
    if (!r.success) {
      toast(r.error, "error");
      return;
    }
    onChanged(flag.key, flag.date, null);
    toast("보정을 지웠습니다.", "success");
    onClose();
  };

  return (
    <BaseModal isOpen onClose={onClose} maxWidth="lg" ariaLabel="퇴실 미체크 보정">
      <div className="bg-white p-5">
        <h2 className="text-subhead font-bold text-ink">퇴실 미체크 보정</h2>
        <p className="mt-1 text-body text-ink">
          {flag.name}
          {flag.key.includes("#") && ` (좌석 ${flag.seat})`} · {dateLabel(flag.date)}
        </p>
        <p className="text-caption text-muted">
          입장 {flag.inTime || "-"} → {flag.reason} {flag.outTime || "-"}
        </p>

        <label htmlFor="correction-input" className="mt-4 block text-caption text-muted">
          출입 기록을 붙여 넣으세요 (입장 → 외출·재입장 … → 강제퇴장)
        </label>
        <textarea
          id="correction-input"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setResult(null);
          }}
          rows={8}
          placeholder={"입장\t09:00:00\n외출\t12:00:00\n재입장\t13:00:00\n강제퇴장\t00:55:00"}
          className="input-admin mt-1 resize-y font-mono"
        />
        <div className="mt-2">
          <Button size="sm" variant="secondary" onClick={() => setResult(parseEventLog(text))} disabled={busy}>
            계산
          </Button>
        </div>

        {result && !result.ok && (
          <p className="mt-3 text-body text-[var(--color-status-error)]">{result.error}</p>
        )}
        {result && result.ok && (
          <div className="mt-4 space-y-3">
            <div className="grid grid-cols-3 gap-2">
              {[
                ["순공부", result.netSec],
                ["총 체류", result.totalSec],
                ["외출(제외)", result.excludedSec],
              ].map(([label, sec]) => (
                <div key={label} className="border border-rule px-3 py-2">
                  <p className="text-caption text-muted">{label}</p>
                  <p className="text-body font-bold tabular-nums text-ink">{fmtHM(sec as number)}</p>
                </div>
              ))}
            </div>
            <ul className="space-y-1">
              {result.events.slice(0, -1).map((a, i) => {
                const b = result.events[i + 1];
                const study = a.type === "entry" || a.type === "reentry";
                return (
                  <li key={i} className="flex justify-between text-caption tabular-nums text-ink">
                    <span>
                      <span className={study ? "text-teal-dark" : "text-muted"}>{study ? "공부" : "외출"}</span>{" "}
                      {a.clock} → {b.clock}
                    </span>
                    <span>{dur(b.sec - a.sec)}</span>
                  </li>
                );
              })}
            </ul>
          </div>
        )}

        <div className="mt-5 flex flex-wrap justify-between gap-2">
          <div>
            {existing && (
              <Button size="sm" variant="ghost" onClick={remove} disabled={busy}>
                보정 지우기
              </Button>
            )}
          </div>
          <div className="flex gap-2">
            <Button size="sm" variant="ghost" onClick={onClose} disabled={busy}>
              닫기
            </Button>
            <Button size="sm" onClick={save} disabled={busy || !result || !result.ok}>
              {busy ? "저장 중…" : "저장"}
            </Button>
          </div>
        </div>
      </div>
    </BaseModal>
  );
}
