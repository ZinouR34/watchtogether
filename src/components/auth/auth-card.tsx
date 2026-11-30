export function AuthCard({
  title,
  subtitle,
  children,
  footer,
}: {
  title: string;
  subtitle: string;
  children: React.ReactNode;
  footer: React.ReactNode;
}) {
  return (
    <div className="rise-in">
      <div className="rounded-2xl border border-white/[0.08] bg-charcoal/90 p-7 shadow-[0_30px_80px_-30px_rgb(0_0_0/0.8)] backdrop-blur sm:p-8">
        <h1 className="font-display text-2xl font-bold">{title}</h1>
        <p className="mt-1.5 text-sm text-muted-foreground">{subtitle}</p>
        <div className="mt-7">{children}</div>
      </div>
      <p className="mt-6 text-center text-sm text-muted-foreground">{footer}</p>
    </div>
  );
}

export function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null;
  return (
    <p id={id} className="text-[13px] text-tally" role="alert">
      {message}
    </p>
  );
}
