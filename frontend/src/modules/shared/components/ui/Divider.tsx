export function Divider({ className = "" }: { className?: string }) {
  return <hr className={`border-t border-black/5 ${className}`} />;
}
