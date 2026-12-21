"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  removeJobPhoto,
  saveJobPhoto,
  startJobPhoto,
} from "@/lib/actions/detail-after-actions";
import type { DetailQuote, PortfolioJob } from "@/lib/detail-quotes";
import { shrinkImage } from "@/lib/shrink-image";
import { createClient } from "@/lib/supabase/client";
import { GOLD_TEXT, GoldTab, Panel } from "@/components/detail/apex-ui";

const BUCKET = "canvas-images";

/**
 * On a paid job: Apex adds "during" and "after" photos. They stay on the job
 * and feed the portfolio on Apex's home and booking link (vehicles only, never
 * the client's name or address).
 */
export function JobPhotos({ quote }: { quote: DetailQuote }) {
  const router = useRouter();
  const [busy, setBusy] = useState<"during" | "after" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);

  async function add(kind: "during" | "after", list: FileList | null) {
    if (!list?.length) return;
    setError(null);
    setBusy(kind);
    try {
      for (const original of Array.from(list).slice(0, 12)) {
        const file = await shrinkImage(original).catch(() => original);
        const type = /^image\/(png|webp)$/.test(file.type)
          ? file.type
          : "image/jpeg";
        const slot = await startJobPhoto({
          quoteId: quote.id,
          kind,
          type,
          size: file.size,
        });
        if (!slot.ok) {
          setError(slot.error);
          break;
        }
        const up = await createClient()
          .storage.from(BUCKET)
          .uploadToSignedUrl(slot.path, slot.uploadToken, file, {
            contentType: type,
          });
        if (up.error) {
          setError("A photo didn't upload. Try it again.");
          continue;
        }
        const saved = await saveJobPhoto({
          quoteId: quote.id,
          path: slot.path,
          kind,
        });
        if (!saved.ok) setError(saved.message);
      }
    } finally {
      setBusy(null);
      router.refresh();
    }
  }

  async function remove(path: string) {
    // Tap twice to remove, no window.confirm (in-app browsers swallow it).
    if (confirm !== path) return setConfirm(path);
    setConfirm(null);
    const res = await removeJobPhoto({ quoteId: quote.id, path });
    if (!res.ok) setError(res.message);
    router.refresh();
  }

  return (
    <div className="mt-3">
      <GoldTab>Job photos</GoldTab>
      <Panel className="space-y-4 rounded-tl-none">
        {(["during", "after"] as const).map((kind) => {
          const photos = quote.jobPhotos.filter((p) => p.kind === kind);
          return (
            <div key={kind}>
              <div
                className="text-sm font-black uppercase"
                style={{ color: GOLD_TEXT }}
              >
                {kind === "during" ? "During" : "After"}
              </div>
              <div className="mt-2 grid grid-cols-4 gap-2">
                {photos.map((p) => (
                  <button
                    type="button"
                    key={p.path}
                    onClick={() => remove(p.path)}
                    className="relative aspect-square overflow-hidden rounded-lg bg-white/10"
                    aria-label="Remove photo"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={p.url}
                      alt=""
                      className="h-full w-full object-cover"
                    />
                    {confirm === p.path && (
                      <span className="absolute inset-0 flex items-center justify-center bg-red-700/80 p-1 text-center text-[11px] font-bold">
                        Tap again to remove
                      </span>
                    )}
                  </button>
                ))}
                <label
                  className="flex aspect-square cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed text-center"
                  style={{ borderColor: GOLD_TEXT, color: GOLD_TEXT }}
                >
                  <span className="text-2xl leading-none">📷</span>
                  <span className="mt-1 text-[10px] font-bold uppercase">
                    {busy === kind ? "Uploading…" : "Add"}
                  </span>
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    className="hidden"
                    disabled={busy != null}
                    onChange={(e) => {
                      void add(kind, e.target.files);
                      e.target.value = "";
                    }}
                  />
                </label>
              </div>
            </div>
          );
        })}
        <p className="text-xs text-white/50">
          These show in your portfolio and on your booking link: just the
          vehicle, never the client&apos;s name or address.
        </p>
        {error && <p className="text-sm text-red-400">{error}</p>}
      </Panel>
    </div>
  );
}

/** Finished jobs as a photo wall: after photos first, then during. */
export function Portfolio({
  jobs,
  title = "Portfolio",
}: {
  jobs: PortfolioJob[];
  title?: string;
}) {
  if (!jobs.length) return null;
  return (
    <div className="mt-5">
      <GoldTab>{title}</GoldTab>
      <Panel className="space-y-4 rounded-tl-none">
        {jobs.map((j) => (
          <div key={j.id}>
            <div className="text-sm font-bold">{j.title}</div>
            <div className="mt-1.5 grid grid-cols-3 gap-1.5">
              {[
                ...j.after.map((u) => ({ u, k: "After" })),
                ...j.during.map((u) => ({ u, k: "During" })),
              ]
                .slice(0, 6)
                .map(({ u, k }) => (
                  <a
                    key={u}
                    href={u}
                    target="_blank"
                    rel="noreferrer"
                    className="relative block aspect-square overflow-hidden rounded-lg bg-white/10"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={u}
                      alt={`${j.title}, ${k.toLowerCase()}`}
                      className="h-full w-full object-cover"
                    />
                    <span
                      className="absolute bottom-1 left-1 rounded bg-black/70 px-1.5 text-[10px] font-bold uppercase"
                      style={{ color: GOLD_TEXT }}
                    >
                      {k}
                    </span>
                  </a>
                ))}
            </div>
          </div>
        ))}
      </Panel>
    </div>
  );
}
