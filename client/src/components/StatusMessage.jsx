const tones = {
  neutral: "text-slate-600",
  success: "text-emerald-800",
  warning: "text-amber-900",
  error: "text-red-700",
};

export default function StatusMessage({
  children,
  error,
  tone = error ? "error" : "neutral",
  id,
}) {
  const isError = error || tone === "error";

  return (
    <div
      id={id}
      role={isError ? "alert" : "status"}
      aria-atomic='true'
      className={`text-sm leading-5 wrap-anywhere ${tones[tone]}`}
    >
      {children ?? error?.message}
      {error?.requestId && (
        <span className='mt-1 block text-xs tabular-nums'>
          Request ID <code>{error.requestId}</code>
        </span>
      )}
    </div>
  );
}
