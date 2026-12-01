interface FormErrorProps {
  message?: string;
  className?: string;
}

/**
 * 폼 에러 메시지 컴포넌트
 *
 * 표준: mt-1 text-small text-red-500
 * message가 없으면 렌더링하지 않음
 */
export function FormError({ message, className }: FormErrorProps) {
  if (!message) return null;
  return (
    // 문자열 결합: cn()은 text-small(크기)과 text-red-500(색)을 같은 묶음으로 보고 크기를 지운다
    <p className={`mt-1 text-small text-red-500 ${className ?? ""}`}>
      {message}
    </p>
  );
}
