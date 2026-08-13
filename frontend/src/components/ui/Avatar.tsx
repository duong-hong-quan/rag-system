interface AvatarProps {
  label: string;
}

export function Avatar({ label }: AvatarProps) {
  return (
    <div
      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-pill bg-accent-subtle text-sm
        font-semibold text-accent"
      aria-hidden="true"
    >
      {label.slice(0, 1).toUpperCase()}
    </div>
  );
}
