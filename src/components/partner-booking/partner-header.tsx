/** The partner's own header: their logo (or initials) and company name on their color. */
export function PartnerHeader({
  companyName,
  logoUrl,
  color,
  sub,
  right,
}: {
  companyName: string;
  logoUrl: string | null;
  color: string;
  sub?: string;
  right?: React.ReactNode;
}) {
  const initials = companyName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join("");
  return (
    <header className="w-full text-white" style={{ background: color }}>
      <div className="mx-auto flex w-full max-w-xl items-center gap-3 px-4 py-4">
        {logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={logoUrl} alt={`${companyName} logo`} className="h-12 w-12 shrink-0 rounded-lg bg-white object-contain p-1" />
        ) : (
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-white/15 text-lg font-black">
            {initials}
          </div>
        )}
        <div className="min-w-0 flex-1">
          <div className="truncate text-lg font-bold leading-tight">{companyName}</div>
          {sub && <div className="truncate text-sm text-white/75">{sub}</div>}
        </div>
        {right}
      </div>
    </header>
  );
}
