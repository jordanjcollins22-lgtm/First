/** Apex Shine's black-and-gold pieces, shared by the client page and the partner builder. */
import type { DetailVehicle } from "@/lib/detail-quotes";

export const GOLD =
  "linear-gradient(135deg, #fbe38e 0%, #e2b33c 40%, #b8860b 70%, #f5d77a 100%)";
export const GOLD_TEXT = "#e9bf4f";

export function GoldTab({ children }: { children: React.ReactNode }) {
  return (
    <div
      className="inline-block py-1.5 pl-4 text-[15px] font-extrabold uppercase tracking-wide text-black"
      style={{
        background: GOLD,
        clipPath: "polygon(0 0, 92% 0, 100% 100%, 0 100%)",
        paddingRight: "2rem",
      }}
    >
      {children}
    </div>
  );
}

export function Panel({
  children,
  className = "",
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section
      className={`rounded-2xl border p-4 ${className}`}
      style={{
        borderColor: GOLD_TEXT,
        background: "linear-gradient(180deg, #0d0d0d 0%, #050505 100%)",
        boxShadow: "0 0 18px rgba(233,191,79,0.12)",
      }}
    >
      {children}
    </section>
  );
}

export function Check() {
  return (
    <svg
      viewBox="0 0 20 20"
      className="mt-0.5 h-4 w-4 shrink-0"
      fill="none"
      stroke={GOLD_TEXT}
      strokeWidth="3"
    >
      <path d="M4 10.5l4 4 8-9" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** The vehicle's own photo when there is one, otherwise a gold car on black. */
export function VehiclePhoto({
  vehicle,
  small = false,
}: {
  vehicle: DetailVehicle;
  small?: boolean;
}) {
  const size = small ? "h-12 w-20" : "h-20 w-32";
  if (vehicle.photo) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={vehicle.photo}
        alt={vehicle.name}
        className={`${size} shrink-0 rounded-lg border object-cover`}
        style={{ borderColor: GOLD_TEXT }}
      />
    );
  }
  return (
    <div
      className={`${size} flex shrink-0 items-center justify-center rounded-lg border`}
      style={{ borderColor: GOLD_TEXT, background: "#0a0a0a" }}
    >
      <svg
        viewBox="0 0 64 28"
        className="w-3/4"
        fill="none"
        stroke={GOLD_TEXT}
        strokeWidth="2"
      >
        <path
          d="M4 20h56M8 20v-5l8-2 8-7h16l10 7 8 2v5"
          strokeLinejoin="round"
        />
        <circle cx="18" cy="21" r="4" fill="#0a0a0a" />
        <circle cx="46" cy="21" r="4" fill="#0a0a0a" />
      </svg>
    </div>
  );
}

export function ApexHeader({
  right,
  sub = "Cleaner cars. Anywhere.",
}: {
  right: string;
  sub?: string;
}) {
  return (
    <>
      <header
        className="flex items-center gap-3 border-b pb-4"
        style={{ borderColor: GOLD_TEXT }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/detail/apex-shine-logo.jpg"
          alt="Apex Shine"
          className="h-16 w-16 rounded-full"
        />
        <div className="min-w-0">
          <div
            className="text-2xl font-black italic leading-none tracking-tight"
            style={{ color: GOLD_TEXT }}
          >
            APEX SHINE
          </div>
          <div className="mt-1 text-[11px] font-semibold uppercase tracking-[0.3em] text-white/90">
            Mobile Detailing
          </div>
        </div>
        <div className="ml-auto shrink-0 text-right">
          <div className="text-base font-black italic leading-tight text-white">
            DETAILING
            <br />
            <span className="text-xl" style={{ color: GOLD_TEXT }}>
              {right}
            </span>
          </div>
          <div className="mt-1 text-[9px] uppercase tracking-[0.2em] text-white/80">
            {sub}
          </div>
        </div>
      </header>
      <div className="mt-2 grid grid-cols-3 text-center text-[11px] font-semibold uppercase text-white/90">
        <span>Premium products</span>
        <span>Professional results</span>
        <span>We come to you</span>
      </div>
    </>
  );
}
