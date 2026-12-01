"use client";

import type { UserRoleType } from "@/domains/user/model";

interface RoleBadgeProps {
  role: UserRoleType;
  size?: "sm" | "md";
}

const roleConfig: Record<UserRoleType, { label: string; className: string }> = {
  student: {
    label: "재원생",
    className: "bg-teal/10 text-teal-dark border-teal/20",
  },
  assistant: {
    label: "조교",
    className: "bg-navy/10 text-navy border-navy/20",
  },
  // 폐지된 역할. 비활성 계정·과거 기록 표시용
  mentor: {
    label: "멘토",
    className: "bg-teal text-white border-teal",
  },
  admin: {
    label: "관리자",
    className: "bg-navy text-white border-navy",
  },
};

export function RoleBadge({ role, size = "md" }: RoleBadgeProps) {
  const config = roleConfig[role];

  return (
    <span
      // 문자열 결합: cn()은 글자 크기(text-caption·text-body)와 글자 색을 같은 묶음으로 보고 색을 지운다
      className={`inline-flex items-center border font-medium ${config.className} ${
        size === "sm" ? "px-2 py-0.5 text-caption" : "px-2.5 py-1 text-body"
      }`}
    >
      {config.label}
    </span>
  );
}
