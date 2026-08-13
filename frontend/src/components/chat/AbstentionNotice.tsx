/**
 * Distinct visual state for a guardrail abstain — deliberately NOT styled as
 * an error, since abstaining is the system working correctly, not failing
 * (proposal §components: guardrail short-circuits rather than fabricating).
 */
export function AbstentionNotice({ message }: { message: string }) {
  return (
    <div className="rounded-md border border-warning/30 bg-warning/10 px-4 py-3 text-sm text-fg-primary">
      <span className="mb-1 block font-medium text-warning">Abstained</span>
      {message}
    </div>
  );
}
