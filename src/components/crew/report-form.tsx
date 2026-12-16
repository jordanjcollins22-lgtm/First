"use client";

import { useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Camera, CheckCircle2, Loader2, MoveRight, PlusCircle, X } from "lucide-react";

import { sendCrewReport, startCrewReportPhoto } from "@/lib/actions/crew-report-actions";
import { MAX_CREW_REPORT_PHOTOS, type CrewReportKind } from "@/lib/crew-reports";
import { shrinkImage } from "@/lib/shrink-image";
import { createClient } from "@/lib/supabase/client";

const BUCKET = "canvas-images";
const NAME_KEY = "crew-report-name";

type Photo = { key: number; preview: string; path: string | null; error: string | null };

const KINDS: { kind: CrewReportKind; title: string; hint: string; Icon: typeof PlusCircle }[] = [
  { kind: "extra_work", title: "Client wants more work", hint: "They asked for something that isn't on the sheet.", Icon: PlusCircle },
  { kind: "position_change", title: "I had to move something", hint: "It went in a different spot than the sheet shows.", Icon: MoveRight },
];

const field =
  "w-full rounded-xl border border-neutral-300 bg-white px-4 py-3 text-base text-neutral-900 outline-none placeholder:text-neutral-400 focus:border-teal-700 focus:ring-2 focus:ring-teal-700/20";

/**
 * "Report from the job", at the bottom of the crew page. Two things a
 * technician can tell the office without a call: the client is asking for
 * more work, or something had to go in a different spot. Nothing about
 * money: a technician never quotes the extra work.
 */
export function CrewReportForm({ token, areas }: { token: string; areas: string[] }) {
  const router = useRouter();
  const test = useSearchParams().get("test") === "1";
  const [kind, setKind] = useState<CrewReportKind | null>(null);
  const [area, setArea] = useState("");
  const [note, setNote] = useState("");
  const [name, setName] = useState("");
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [website, setWebsite] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<CrewReportKind | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const nextKey = useRef(1);

  // The same phone sends most of a crew's reports: bring back the name it typed last time.
  function recallName() {
    if (name) return;
    try {
      const saved = window.localStorage.getItem(NAME_KEY);
      if (saved) setName(saved);
    } catch {
      // Private mode: the name is just typed again.
    }
  }

  const uploading = photos.some((p) => !p.path && !p.error);
  const ready = photos.filter((p) => p.path);

  async function addFiles(list: FileList | null) {
    if (!list) return;
    setError(null);
    const files = Array.from(list).slice(0, Math.max(0, MAX_CREW_REPORT_PHOTOS - photos.length));
    const added = files.map((f) => ({ key: nextKey.current++, preview: URL.createObjectURL(f), path: null, error: null }));
    setPhotos((was) => [...was, ...added]);
    await Promise.all(
      files.map(async (original, i) => {
        const key = added[i].key;
        const set = (patch: Partial<Photo>) => setPhotos((was) => was.map((p) => (p.key === key ? { ...p, ...patch } : p)));
        try {
          const file = await shrinkImage(original).catch(() => original);
          const type = /^image\/(png|webp)$/.test(file.type) ? file.type : "image/jpeg";
          const slot = await startCrewReportPhoto({ token, type, size: file.size });
          if (!slot.ok) return set({ error: slot.error });
          const sent = await createClient().storage.from(BUCKET).uploadToSignedUrl(slot.path, slot.uploadToken, file, { contentType: type });
          if (sent.error) return set({ error: "Didn't upload. Tap the X and try again." });
          set({ path: slot.path });
        } catch {
          set({ error: "Didn't upload. Tap the X and try again." });
        }
      }),
    );
  }

  function remove(photo: Photo) {
    setPhotos((was) => was.filter((p) => p.key !== photo.key));
    URL.revokeObjectURL(photo.preview);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!kind) return;
    if (uploading) return setError("Hang on, your photo is still uploading.");
    setSending(true);
    setError(null);
    const result = await sendCrewReport({
      token,
      kind,
      area,
      note,
      reporterName: name,
      photoPaths: ready.map((p) => p.path!),
      website,
      test,
    });
    setSending(false);
    if (!result.ok) return setError(result.error);
    try {
      if (name.trim()) window.localStorage.setItem(NAME_KEY, name.trim());
    } catch {
      // Private mode.
    }
    photos.forEach((p) => URL.revokeObjectURL(p.preview));
    setDone(kind);
    setKind(null);
    setArea("");
    setNote("");
    setPhotos([]);
    router.refresh();
  }

  return (
    <section id="report" className="flex flex-col gap-3 rounded-lg border-2 border-teal-700 p-4">
      <div>
        <h2 className="text-lg font-bold leading-tight">Report from the job</h2>
        <p className="text-sm text-muted-foreground">Tell the office here instead of writing on the sheet.</p>
      </div>

      {done && (
        <div className="flex items-start gap-3 rounded-lg bg-teal-50 p-3 text-teal-950" role="status">
          <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0 text-teal-700" />
          <div className="text-sm">
            <p className="font-semibold">Sent to the office.</p>
            <p>
              {done === "extra_work"
                ? "Don't give the client a price. The office will call them about it."
                : "The office will reprint the sheet so it's installed the same way next time."}
            </p>
          </div>
        </div>
      )}

      <div className="grid gap-2 sm:grid-cols-2">
        {KINDS.map(({ kind: k, title, hint, Icon }) => (
          <button
            key={k}
            type="button"
            aria-pressed={kind === k}
            onClick={() => {
              setKind(k);
              recallName();
              setDone(null);
              setError(null);
            }}
            className={`flex items-center gap-3 rounded-xl border-2 px-4 py-3 text-left ${
              kind === k ? "border-teal-700 bg-teal-50" : "border-neutral-300 bg-white"
            }`}
          >
            <Icon className="h-7 w-7 shrink-0 text-teal-700" />
            <span>
              <span className="block text-base font-semibold text-neutral-900">{title}</span>
              <span className="block text-xs text-neutral-600">{hint}</span>
            </span>
          </button>
        ))}
      </div>

      {kind && (
        <form onSubmit={submit} className="flex flex-col gap-3">
          {areas.length > 0 && (
            <div>
              <p className="mb-1.5 text-sm font-semibold">Which area?</p>
              <div className="flex flex-wrap gap-2">
                {[...areas, "Somewhere else"].map((a) => (
                  <button
                    key={a}
                    type="button"
                    aria-pressed={area === a}
                    onClick={() => setArea(area === a ? "" : a)}
                    className={`rounded-full border px-3 py-2 text-sm font-medium ${
                      area === a ? "border-teal-700 bg-teal-700 text-white" : "border-neutral-300 bg-white text-neutral-900"
                    }`}
                  >
                    {a}
                  </button>
                ))}
              </div>
            </div>
          )}

          <label className="block">
            <span className="mb-1.5 block text-sm font-semibold">
              {kind === "extra_work" ? "What is the client asking for?" : "What moved, and where is it now?"}
            </span>
            <textarea
              className={`${field} min-h-28`}
              placeholder={
                kind === "extra_work"
                  ? "Example: wants the side bed mulched too, about the same size as the front one"
                  : "Example: controller is behind the gutter on the right side of the garage, not on the porch by the outlet"
              }
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </label>

          <div>
            <p className="mb-1.5 text-sm font-semibold">
              {kind === "extra_work" ? "Photo of what they want done (if you can)" : "Photo of where it is now"}
            </p>
            <div className="flex flex-wrap gap-2">
              {photos.map((p) => (
                <div key={p.key} className="relative h-24 w-24 overflow-hidden rounded-lg border border-neutral-300">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={p.preview} alt="Your photo" className="h-full w-full object-cover" />
                  {!p.path && !p.error && (
                    <span className="absolute inset-0 flex items-center justify-center bg-black/40">
                      <Loader2 className="h-6 w-6 animate-spin text-white" />
                    </span>
                  )}
                  {p.error && <span className="absolute inset-x-0 bottom-0 bg-red-600 px-1 py-0.5 text-[10px] leading-tight text-white">{p.error}</span>}
                  <button
                    type="button"
                    aria-label="Remove photo"
                    onClick={() => remove(p)}
                    className="absolute right-1 top-1 flex h-7 w-7 items-center justify-center rounded-full bg-black/70 text-white"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              ))}
              {photos.length < MAX_CREW_REPORT_PHOTOS && (
                <button
                  type="button"
                  onClick={() => fileInput.current?.click()}
                  className="flex h-24 w-24 flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed border-neutral-400 bg-white text-neutral-700"
                >
                  <Camera className="h-6 w-6" />
                  <span className="text-xs font-semibold">{photos.length ? "Add more" : "Take photo"}</span>
                </button>
              )}
            </div>
            <input
              ref={fileInput}
              type="file"
              accept="image/*"
              capture="environment"
              multiple
              className="hidden"
              onChange={(e) => {
                void addFiles(e.target.files);
                e.target.value = "";
              }}
            />
          </div>

          <input className={field} placeholder="Your name" autoComplete="given-name" value={name} onChange={(e) => setName(e.target.value)} />
          <input className="hidden" tabIndex={-1} autoComplete="off" aria-hidden="true" value={website} onChange={(e) => setWebsite(e.target.value)} />

          {kind === "extra_work" && <p className="text-xs text-muted-foreground">Don&apos;t give the client a price. The office prices it and calls them.</p>}
          {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
          <button
            type="submit"
            disabled={sending || uploading}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-teal-700 px-4 py-4 text-lg font-semibold text-white disabled:opacity-60"
          >
            {(sending || uploading) && <Loader2 className="h-5 w-5 animate-spin" />}
            {uploading ? "Uploading photo" : "Send to the office"}
          </button>
        </form>
      )}
    </section>
  );
}
