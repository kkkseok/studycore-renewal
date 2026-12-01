"use client";

import { useRef, useState, type DragEvent } from "react";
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
  const [dragOver, setDragOver] = useState(false);
  const blocked = disabled || reading;

  const handle = async (file: File | undefined) => {
    if (!file) return;
    if (!/\.xlsx?$/i.test(file.name)) {
      onError("엑셀 파일(.xlsx, .xls)만 올릴 수 있습니다.");
      return;
    }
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

  // 끌어다 놓기: 영역 전체가 놓는 곳. 안쪽 요소로 옮겨 갈 때 생기는 dragleave는 무시한다
  const onDragOver = (e: DragEvent<HTMLLabelElement>) => {
    e.preventDefault(); // 기본 동작(브라우저가 파일을 여는 것) 막기
    e.dataTransfer.dropEffect = blocked ? "none" : "copy";
    if (!blocked) setDragOver(true);
  };
  const onDragLeave = (e: DragEvent<HTMLLabelElement>) => {
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    setDragOver(false);
  };
  const onDrop = (e: DragEvent<HTMLLabelElement>) => {
    e.preventDefault();
    setDragOver(false);
    if (blocked) return;
    const files = e.dataTransfer.files;
    if (files.length > 1) {
      onError("파일은 한 번에 하나만 올릴 수 있습니다.");
      return;
    }
    void handle(files[0]);
  };

  return (
    <div>
      <label
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
        className={`flex flex-col items-center justify-center gap-1 border border-dashed px-4 py-5 text-center transition-colors duration-200 has-[:focus-visible]:border-navy ${
          dragOver ? "border-navy bg-stone" : "border-rule bg-white"
        } ${blocked ? "opacity-50" : "cursor-pointer hover:bg-stone"}`}
      >
        <Upload className="h-5 w-5 text-muted" aria-hidden />
        <span className="text-body font-medium text-ink">
          {reading ? "읽는 중…" : dragOver ? "여기에 놓으세요" : label}
        </span>
        <span className="text-caption text-muted">파일을 끌어다 놓거나 눌러서 선택 · .xlsx, .xls</span>
        <input
          ref={inputRef}
          type="file"
          accept=".xlsx,.xls"
          className="sr-only"
          disabled={blocked}
          onChange={(e) => handle(e.target.files?.[0])}
        />
      </label>
      {fileName && <p className="mt-1 truncate text-caption text-muted">{fileName}</p>}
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
