"use client";

import type { KeyboardEvent, ReactNode, SelectHTMLAttributes } from "react";
import { Search, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * 어드민 목록 화면 공통 규칙 (src/app/admin/CLAUDE.md "목록 화면 규칙")
 * - 도구줄 한 줄: 왼쪽 건수·검색·필터, 오른쪽 주 버튼
 * - 행 전체가 상세로 가는 링크 (마우스·Enter 모두)
 * - 빈 값은 비우고, 모든 행이 같은 기본 상태는 배지를 생략해 예외만 보인다
 */
export const listStyles = {
  panel: "border border-rule bg-white",
  headRow: "border-b border-rule bg-stone text-caption text-muted",
  th: "px-3 py-2 text-left font-normal whitespace-nowrap",
  row: "border-b border-rule last:border-b-0 cursor-pointer hover:bg-stone transition-colors duration-200",
  td: "px-3 py-2.5 text-body align-middle",
  empty: "px-3 py-10 text-center text-body text-muted",
} as const;

export function AdminToolbar({
  children,
  actions,
}: {
  children?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
      <div className="flex flex-wrap items-center gap-2">{children}</div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </div>
  );
}

export function ToolbarCount({ children }: { children: ReactNode }) {
  return <span className="text-secondary text-muted tabular-nums">{children}</span>;
}

export function AdminSearchInput({
  value,
  onChange,
  placeholder,
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  className?: string;
}) {
  return (
    <label className={cn("relative block w-full sm:w-60", className)}>
      <span className="sr-only">{placeholder}</span>
      <Search
        className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted"
        aria-hidden
      />
      <input
        type="search"
        className="input-admin"
        // input-admin의 좌우 패딩보다 우선해 아이콘 자리를 비운다
        style={{ paddingLeft: "2rem" }}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}

export function AdminSelect({
  className,
  children,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    // input-admin은 w-full이 레이어 밖에 있어 w-auto로 덮이지 않으므로 같은 모양을 직접 쓴다.
    // 문자열 결합: cn()은 text-body(크기)와 text-ink(색)를 같은 묶음으로 보고 하나를 지운다
    <select
      {...props}
      className={`border border-rule bg-white px-3 py-2 text-body text-ink focus:border-navy focus:outline-none transition-colors duration-200 cursor-pointer ${
        className ?? ""
      }`}
    >
      {children}
    </select>
  );
}

/**
 * 행 전체를 링크처럼: 클릭과 Enter로 연다.
 * 행 안의 버튼·체크박스는 이벤트 전파를 막아야 한다 (stopPropagation)
 */
/**
 * 목록 ↔ 상세를 오갈 때 주소의 필터(상태·쪽 등)만 골라 "?a=b" 꼴로 돌려준다(없으면 "").
 * 목록은 상세 링크 뒤에, 상세는 "목록으로" 링크 뒤에 붙인다.
 * 검색어처럼 이름·전화번호가 들어갈 수 있는 값은 keys에 넣지 않는다.
 */
export function pickQuery(searchParams: { get(key: string): string | null }, keys: string[]): string {
  const out = new URLSearchParams();
  for (const key of keys) {
    const value = searchParams.get(key);
    if (value) out.set(key, value);
  }
  const qs = out.toString();
  return qs ? `?${qs}` : "";
}

export function rowLinkProps(onOpen: () => void) {
  return {
    tabIndex: 0,
    onClick: onOpen,
    onKeyDown: (e: KeyboardEvent<HTMLElement>) => {
      // 행 안의 버튼에서 누른 Enter는 그 버튼이 처리한다
      if (e.key === "Enter" && e.target === e.currentTarget) {
        e.preventDefault();
        onOpen();
      }
    },
  };
}

/** 행 끝의 삭제 버튼 (행 클릭으로 번지지 않음) */
export function RowDeleteButton({ onClick, label = "삭제" }: { onClick: () => void; label?: string }) {
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      onKeyDown={(e) => e.stopPropagation()}
      aria-label={label}
      title={label}
      className="p-1.5 text-muted hover:text-[var(--color-status-error)] transition-colors duration-200 cursor-pointer"
    >
      <Trash2 className="h-4 w-4" aria-hidden />
    </button>
  );
}
