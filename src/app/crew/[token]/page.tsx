import type { Metadata } from "next";
import { Suspense } from "react";

import { FocusableSiteMap } from "@/components/proposal/focusable-site-map";
import { CrewPhoto } from "@/components/crew/crew-photo";
import { CrewReportForm } from "@/components/crew/report-form";
import { LotPicker } from "@/components/intake/lot-picker";
import { canvasImageUrl } from "@/lib/canvas-image-url";
import { crewZoneLabel, jobIdFromCrewToken } from "@/lib/crew-link";
import { loadCrewJob, loadCrewLayout } from "@/lib/data/crew-job";
import { loadCrewReports } from "@/lib/data/crew-reports";
import { loadJobCrew, mulchPasses } from "@/lib/data/training";
import { fetchLotFromCounty } from "@/lib/data/lot-map";
import { isSupabaseConfigured } from "@/lib/env";
import { PREVIEW } from "@/lib/storage-image-url";
import { isMulchJob } from "@/lib/training/mulch-quiz";
import { focusFrame } from "@/lib/zone-focus";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Crew map · JS Landscaping",
  // A crew link is for the crew it was texted to, not for search engines.
  robots: { index: false, follow: false },
};

/** "2026-11-28" reads as "Sat, Nov 28". */
function dayLabel(day: string): string {
  const d = new Date(`${day}T12:00:00Z`);
  return d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
}

/**
 * The crew's page for one job, opened from a texted link with no login:
 * the address, what's left to do on this visit and any hazard, the scope area by area, the site map and the photos.
 * At the bottom a technician can report from the job: the client is asking for more work, or something had to go in
 * a different spot (those stay on the page as "Changed on site" until the office reprints the sheet).
 * Nothing about money: no client price and no crew pay (the link gets forwarded to contractors, whose fee only the
 * office knows). The office's project notes stay off it (hazards are still picked out of them).
 */
export default async function CrewPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const jobId = isSupabaseConfigured ? jobIdFromCrewToken(token) : null;
  const job = jobId ? await loadCrewJob(jobId) : null;

  if (!job) {
    return (
      <div className="mx-auto w-full max-w-md px-4 py-16 text-center">
        <p className="text-lg font-semibold">This crew link isn&apos;t valid.</p>
        <p className="mt-1 text-sm text-muted-foreground">Ask the office for a new one.</p>
      </div>
    );
  }

  const reports = await loadCrewReports(job.jobId);
  const moved = reports.filter((r) => r.kind === "position_change");
  const asked = reports.filter((r) => r.kind === "extra_work");
  const areas = [...new Set(job.zones.map((z, i) => crewZoneLabel(z.zoneName, i + 1, z.zoneTag)))];

  const layout = await loadCrewLayout(job.jobId);
  // A mulch job: every technician on it passes the mulch bed quiz before they start.
  const mulchCrew = isMulchJob(job.zones) ? await loadJobCrew(job.jobId) : [];
  const mulchPassed = await mulchPasses(mulchCrew.map((c) => c.profileId));
  const mulchUntrained = isMulchJob(job.zones) && (mulchCrew.length === 0 || mulchCrew.some((c) => !mulchPassed.has(c.profileId)));
  const hasMap = !layout && Boolean(job.siteImagePath && job.siteImageTransform);
  const lot =
    !layout && !hasMap && job.lat != null && job.lng != null ? await fetchLotFromCounty(job.lat, job.lng, job.address).catch(() => null) : null;
  const drawn = job.zones.filter((z) => z.points.length >= 2);
  const frame =
    hasMap && drawn.length
      ? focusFrame(
          drawn.flatMap((z) => [...z.points, ...(z.shapes ?? []).flat()]),
          job.siteImageTransform!.canvasWidth,
          job.siteImageTransform!.canvasHeight,
          { padding: 60 }
        )
      : undefined;
  const directions = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(job.address)}`;

  return (
    <main className="mx-auto flex w-full max-w-2xl flex-col gap-5 px-4 pb-16 pt-6">
      <header className="flex flex-col gap-1">
        <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">JS Landscaping · Crew map</p>
        <h1 className="text-2xl font-bold leading-tight">{job.clientName || "Client"}</h1>
        <p className="text-base font-medium">{job.title}</p>
        <p className="text-sm text-muted-foreground">{job.address}</p>
        <a href={directions} target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex w-fit rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground">
          Directions
        </a>
      </header>


      {job.hazards.length > 0 && (
        <section className="flex flex-col gap-1 rounded-lg border-2 border-amber-500 bg-amber-50 p-4 text-amber-950">
          <h2 className="text-sm font-bold uppercase tracking-wider">Watch out</h2>
          <ul className="list-disc pl-5 text-sm font-medium leading-relaxed">
            {job.hazards.map((h) => (
              <li key={h}>{h}</li>
            ))}
          </ul>
        </section>
      )}

      {moved.length > 0 && (
        <section id="reports" className="flex flex-col gap-3 rounded-lg border-2 border-blue-600 bg-blue-50 p-4 text-blue-950">
          <div>
            <h2 className="text-sm font-bold uppercase tracking-wider">Changed on site</h2>
            <p className="text-sm">Install it this way, not the way the printed sheet shows.</p>
          </div>
          {moved.map((r) => (
            <article key={r.id} className="flex flex-col gap-2">
              <p className="text-base font-medium leading-relaxed">
                {r.area ? <span className="font-bold">{r.area}: </span> : null}
                {r.note}
              </p>
              {r.photoPaths.length > 0 && (
                <div className="flex snap-x gap-2 overflow-x-auto pb-1">
                  {r.photoPaths.map((p) => (
                    <CrewPhoto key={p} href={canvasImageUrl(p)} src={canvasImageUrl(p, PREVIEW)} alt="Where it is now" />
                  ))}
                </div>
              )}
              <p className="text-xs">
                {r.reporterName ? `${r.reporterName}, ` : ""}
                {dayLabel(r.createdAt.slice(0, 10))}
              </p>
            </article>
          ))}
        </section>
      )}

      {isMulchJob(job.zones) && (
        <section
          className={`flex flex-col gap-2 rounded-lg border-2 p-4 ${mulchUntrained ? "border-amber-500 bg-amber-50 text-amber-950" : "border-teal-700 bg-teal-50 text-teal-950"}`}
        >
          <h2 className="text-sm font-bold uppercase tracking-wider">Mulch training</h2>
          <p className="text-sm">
            {mulchUntrained
              ? "Before your first mulch job, watch the mulch bed video and pass the quiz."
              : "Everyone on this job has passed the mulch bed quiz."}
          </p>
          {mulchCrew.length > 0 && (
            <ul className="flex flex-col gap-1 text-sm font-medium">
              {mulchCrew.map((c) => (
                <li key={c.profileId}>
                  {mulchPassed.has(c.profileId) ? "✓" : "○"} {c.name}
                  {mulchPassed.has(c.profileId) ? " · passed" : " · not yet"}
                </li>
              ))}
            </ul>
          )}
          <a
            href={`/crew/${job.jobId}/mulch-training`}
            className={`mt-1 inline-flex w-fit rounded-md px-4 py-2 text-sm font-semibold text-white ${mulchUntrained ? "bg-amber-600" : "bg-teal-700"}`}
          >
            {mulchUntrained ? "Watch and take the quiz" : "Watch the video again"}
          </a>
        </section>
      )}

      {job.leftToDo && (
        <section className="flex flex-col gap-1 rounded-lg border-2 border-primary p-4">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
            Left to do{job.visitDay ? ` · ${dayLabel(job.visitDay)}` : ""}
          </h2>
          <p className="text-base font-medium leading-relaxed">{job.leftToDo}</p>
          <p className="text-xs text-muted-foreground">The full scope is below for reference.</p>
        </section>
      )}

      {layout && (
        <section className="flex flex-col gap-2">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">Install layout</h2>
          <a href={canvasImageUrl(layout)} target="_blank" rel="noopener noreferrer" className="block">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={canvasImageUrl(layout)} alt="Where each run goes" className="block h-auto w-full rounded-lg border" />
          </a>
          <p className="text-xs text-muted-foreground">Tap the picture to zoom in.</p>
        </section>
      )}

      {hasMap ? (
        <section className="flex flex-col gap-2">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">Site map</h2>
          <FocusableSiteMap
            imagePath={job.siteImagePath!}
            transform={job.siteImageTransform!}
            zones={job.zones.map((z, i) => ({ zoneName: crewZoneLabel(z.zoneName, i + 1, z.zoneTag), color: z.color, points: z.points, shapes: z.shapes, number: i + 1 }))}
            defaultFrame={frame}
            numbered
            dimSurroundings
          />
        </section>
      ) : lot ? (
        <section className="flex flex-col gap-2">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">Site map</h2>
          <LotPicker
            lot={lot}
            picked={job.crewMap?.areas ?? ["whole"]}
            initialTurn={job.crewMap?.turn ?? 0}
            readOnly
            caption={job.crewMap ? "The work area, on the county property line." : "Property line and house from the county map."}
          />
        </section>
      ) : null}

      {(layout || hasMap || lot) && (
        <p className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          The map is a guide and isn&apos;t always exact. If it doesn&apos;t match what you see on site, go by the photos below.
        </p>
      )}

      {job.zones.length > 0 && (
        <section className="flex flex-col gap-4">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">Scope of work</h2>
          {job.zones.map((z, i) => (
            <article key={i} className="flex flex-col gap-2 rounded-lg border p-4">
              <div className="flex items-center gap-2">
                <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-full px-1.5 text-xs font-bold text-white" style={{ background: z.color }}>
                  {i + 1}
                </span>
                <h3 className="font-semibold">
                  {crewZoneLabel(z.zoneName, i + 1, z.zoneTag)}
                  {z.serviceLabel ? <span className="font-normal text-muted-foreground"> · {z.serviceLabel}</span> : null}
                </h3>
              </div>
              <p className="text-sm leading-relaxed">{z.scopeText}</p>
              {z.details.length > 0 && (
                <ul className="list-disc pl-5 text-sm text-muted-foreground">
                  {z.details.map((d, k) => (
                    <li key={k}>{d}</li>
                  ))}
                </ul>
              )}
              {z.photoPaths.length > 0 && (
                <div className="flex snap-x gap-2 overflow-x-auto pb-1">
                  {z.photoPaths.map((p) => (
                    <CrewPhoto key={p} href={canvasImageUrl(p)} src={canvasImageUrl(p, PREVIEW)} alt={`${crewZoneLabel(z.zoneName, i + 1, z.zoneTag)} photo`}>
                      {(z.photoTaps[p] ?? []).map((t, k) => (
                        <span
                          key={k}
                          aria-label="Tapped spot"
                          className="pointer-events-none absolute h-9 w-9 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-red-600 shadow-[0_0_0_2px_white]"
                          style={{ left: `${t.x * 100}%`, top: `${t.y * 100}%` }}
                        />
                      ))}
                    </CrewPhoto>
                  ))}
                </div>
              )}
            </article>
          ))}
        </section>
      )}

      {job.zones.length === 0 && !job.leftToDo && <p className="text-sm text-muted-foreground">No written scope yet. Check with the office.</p>}

      {asked.length > 0 && (
        <section id={moved.length ? undefined : "reports"} className="flex flex-col gap-2 rounded-lg border p-4">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">Client asked for more · with the office</h2>
          <ul className="list-disc pl-5 text-sm leading-relaxed">
            {asked.map((r) => (
              <li key={r.id}>
                {r.area ? <span className="font-semibold">{r.area}: </span> : null}
                {r.note}
              </li>
            ))}
          </ul>
          <p className="text-xs text-muted-foreground">Not part of the job until the office adds it. Don&apos;t give a price.</p>
        </section>
      )}

      <Suspense fallback={null}>
        <CrewReportForm token={job.jobId} areas={areas} />
      </Suspense>

      <p className="text-xs text-muted-foreground">Questions on site? Call the office before changing the plan.</p>
    </main>
  );
}
