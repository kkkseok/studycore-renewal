"use client";

import { useMemo, useState } from "react";
import { AdminSearchInput, AdminSelect, AdminToolbar, ToolbarCount } from "@/components/admin/AdminList";
import { fmtHM } from "@/domains/report/calc/corrections";
import { collectCheckoutFlags, type CheckoutFlag } from "@/domains/report/service";
import type { ReportCorrection, ReportDataset } from "@/domains/report/model";
import { CorrectionModal, dateLabel } from "./CorrectionModal";
import { ymLabel } from "./ExcelPicker";

type Sort = "name" | "recent" | "prov";

/** 퇴실 미체크(자동퇴장·미복귀) 날 목록 — 학생별로 묶고, 보정하면 목록에서 빠진다 */
export function CheckoutFlagList({
  dataset,
  corrections,
  onCorrectionChanged,
}: {
  dataset: ReportDataset;
  corrections: Record<string, ReportCorrection>;
  onCorrectionChanged: (key: string, date: string, correction: ReportCorrection | null) => void;
}) {
  const latestMonth = dataset.months[dataset.months.length - 1] ?? "";
  const [month, setMonth] = useState<string>(latestMonth);
  const [term, setTerm] = useState("");
  const [sort, setSort] = useState<Sort>("name");
  const [showDone, setShowDone] = useState(false);
  const [editing, setEditing] = useState<CheckoutFlag | null>(null);

  const flags = useMemo(
    () => collectCheckoutFlags(dataset, corrections, month || null),
    [dataset, corrections, month]
  );
  const remain = flags.filter((f) => !f.corrected).length;
  const done = flags.length - remain;

  const groups = useMemo(() => {
    const q = term.trim();
    const byKey = new Map<string, CheckoutFlag[]>();
    flags.forEach((f) => {
      if (f.corrected && !showDone) return;
      if (q && !f.name.includes(q)) return;
      byKey.set(f.key, [...(byKey.get(f.key) ?? []), f]);
    });
    const list = [...byKey.values()].map((items) => ({
      items: items.slice().sort((a, b) =>
        sort === "prov" ? b.provSec - a.provSec : sort === "recent" ? b.date.localeCompare(a.date) : a.date.localeCompare(b.date)
      ),
      prov: items.reduce((s, i) => s + i.provSec, 0),
      latest: items.reduce((s, i) => (i.date > s ? i.date : s), ""),
    }));
    return list.sort((a, b) =>
      sort === "prov"
        ? b.prov - a.prov
        : sort === "recent"
          ? b.latest.localeCompare(a.latest)
          : a.items[0].name.localeCompare(b.items[0].name, "ko")
    );
  }, [flags, term, sort, showDone]);

  return (
    <section>
      <h2 className="mb-1 text-subhead font-bold text-ink">퇴실 미체크 확인</h2>
      <p className="mb-3 text-caption text-muted">
        퇴실을 찍지 않아 자동퇴장된 날입니다. 출입 기록으로 보정하면 리포트의 순공부시간이 실제 값으로 바뀝니다.
      </p>
      <AdminToolbar>
        <ToolbarCount>
          남은 {remain}건{done > 0 && ` · 완료 ${done}건`}
        </ToolbarCount>
        <AdminSelect value={month} onChange={(e) => setMonth(e.target.value)} aria-label="월">
          <option value="">전체 월</option>
          {dataset.months
            .slice()
            .reverse()
            .map((m) => (
              <option key={m} value={m}>
                {ymLabel(m)}
              </option>
            ))}
        </AdminSelect>
        <AdminSearchInput value={term} onChange={setTerm} placeholder="학생 이름" />
        <AdminSelect value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="정렬">
          <option value="name">이름순</option>
          <option value="recent">최근 날짜순</option>
          <option value="prov">임시 시간 많은 순</option>
        </AdminSelect>
        <label className="flex items-center gap-1.5 text-body text-ink cursor-pointer">
          <input type="checkbox" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} />
          완료 포함
        </label>
      </AdminToolbar>

      {groups.length === 0 ? (
        <p className="border border-rule bg-white px-3 py-10 text-center text-body text-muted">
          확인할 항목이 없습니다.
        </p>
      ) : (
        <div className="space-y-2">
          {groups.map(({ items }) => (
            <div key={items[0].key} className="border border-rule bg-white">
              <div className="flex items-center justify-between border-b border-rule bg-stone px-3 py-2">
                <p className="text-body font-medium text-ink">
                  {items[0].name}
                  {items[0].key.includes("#") && (
                    <span className="ml-1 text-caption text-muted">(좌석 {items[0].seat})</span>
                  )}
                </p>
                <span className="text-caption text-muted tabular-nums">{items.length}건</span>
              </div>
              <ul>
                {items.map((f) => {
                  const corr = corrections[`${f.key}|${f.date}`];
                  return (
                    <li
                      key={f.date}
                      className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-rule px-3 py-2 last:border-b-0"
                    >
                      <span className="w-28 text-body text-ink tabular-nums">{dateLabel(f.date)}</span>
                      <span className="flex-1 text-caption text-muted tabular-nums">
                        입장 {f.inTime || "-"} → {f.reason} {f.outTime || "-"}
                      </span>
                      <span
                        className={`text-caption tabular-nums ${
                          f.corrected ? "text-teal-dark" : "text-[var(--color-status-warning)]"
                        }`}
                      >
                        {f.corrected ? `완료 ${fmtHM(corr?.netSec)}` : `확인 필요 ${fmtHM(f.provSec)}`}
                      </span>
                      <button
                        type="button"
                        onClick={() => setEditing(f)}
                        className="border border-rule px-3 py-1 text-caption text-ink hover:border-navy transition-colors duration-200 cursor-pointer"
                      >
                        {f.corrected ? "수정" : "확인"}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      )}

      {editing && (
        <CorrectionModal
          flag={editing}
          existing={corrections[`${editing.key}|${editing.date}`] ?? null}
          dataset={dataset}
          corrections={corrections}
          onClose={() => setEditing(null)}
          onChanged={onCorrectionChanged}
        />
      )}
    </section>
  );
}
