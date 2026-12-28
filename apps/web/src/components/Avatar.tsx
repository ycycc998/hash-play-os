import { cn, initials } from '@web/lib/utils';

interface AvatarProps {
  name: string;
  photoUrl?: string | null;
  className?: string;
}

export function Avatar({ name, photoUrl, className }: AvatarProps) {
  if (photoUrl) {
    return (
      <img
        src={photoUrl}
        alt={name}
        referrerPolicy="no-referrer"
        className={cn('size-11 shrink-0 rounded-full object-cover', className)}
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-accent text-sm font-bold text-accent-foreground',
        className,
      )}
    >
      {initials(name)}
    </span>
  );
}
