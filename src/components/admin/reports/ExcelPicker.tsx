"use client";

import { useRef, useState } from "react";
import { Upload } from "lucide-react";
import type { Row } from "@/domains/report/model";

/**
 * 엑셀 첫 시트 → 행 배열 (대시보드와 같은 옵션: header:1, raw:true, defval:null).
 * 파싱은 원장 브라우저에서 한다 — 출결 시각을 브라우저 시간대(KST)로 해석해야 대시보드와 같다.
 * xlsx는 이 화면에서만 쓰므로 필요할 때 불러온다.
 */
async function readExcelRows(file: File): Promise<Row[]> {
  const XLSX = await import("xlsx");
  const wb = XLSX.read(new Uint8Array(await file.arrayBuffer()), { type: "array" });
  const ws = wb.Sheets[wb.SheetNames[0]];
  return XLSX.utils.sheet_to_json<Row>(ws, { header: 1, raw: true, defval: null });
}

export function ExcelPicker({
  label,
  onRows,
  onError,
  disabled,
}: {
  label: string;
  onRows: (rows: Row[], fileName: string) => void;
  onError: (message: string) => void;
  disabled?: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState("");
  const [reading, setReading] = useState(false);

  const handle = async (file: File | undefined) => {
    if (!file) return;
    setFileName(file.name);
    setReading(true);
    try {
      onRows(await readExcelRows(file), file.name);
    } catch (e) {
      onError(`엑셀 파일을 읽지 못했습니다: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setReading(false);
      // 같은 파일을 다시 골라도 change가 일어나게
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      <label
        className={`inline-flex items-center gap-2 border border-rule bg-white px-3 py-2 text-body text-ink transition-colors duration-200 ${
          disabled || reading ? "opacity-50" : "cursor-pointer hover:bg-stone"
        }`}
      >
        <Upload className="h-4 w-4" aria-hidden />
        {reading ? "읽는 중…" : label}
        <input
          ref={inputRef}
          type="file"
          accept=".xlsx,.xls"
          className="hidden"
          disabled={disabled || reading}
          onChange={(e) => handle(e.target.files?.[0])}
        />
      </label>
      {fileName && <span className="text-caption text-muted">{fileName}</span>}
    </div>
  );
}

/** 미리보기 숫자 칸 */
export function PreviewStat({ value, label, warn }: { value: string | number; label: string; warn?: boolean }) {
  return (
    <div className="border border-rule bg-white px-3 py-2">
      <p
        className={`text-subhead font-bold tabular-nums ${
          warn ? "text-[var(--color-status-warning)]" : "text-ink"
        }`}
      >
        {value}
      </p>
      <p className="text-caption text-muted">{label}</p>
    </div>
  );
}

export function ymLabel(m: string): string {
  return `${Number(m.slice(0, 4))}년 ${Number(m.slice(5, 7))}월`;
}
