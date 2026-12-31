"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { saveShelf, saveStock } from "@/lib/actions/inventory-office-actions";
import type { ItemLevel } from "@/lib/data/inventory-office";

const INITIALS_KEY = "pick-initials";

/** One item on the office inventory page: shelf label, levels, and count / receive. */
export function InventoryItemRow({ item, groupName }: { item: ItemLevel; groupName: string | null }) {
  const router = useRouter();
  const [shelf, setShelf] = useState(item.shelf ?? "");
  const [qty, setQty] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const name = item.sizeLabel ? `${item.name}, ${item.sizeLabel}${item.unit ? ` / ${item.unit}` : ""}` : item.name;
  const low = item.available != null && item.reorderAt != null && item.available <= item.reorderAt;

  function stock(mode: "count" | "receive") {
    setError(null);
    const initials = localStorage.getItem(INITIALS_KEY) || prompt("Your initials") || "";
    localStorage.setItem(INITIALS_KEY, initials);
    startTransition(async () => {
      const res = await saveStock({ itemId: item.id, mode, qty: Number(qty), initials });
      if (!res.ok) setError(res.error);
      else setQty("");
      router.refresh();
    });
  }

  return (
    <tr className="border-t align-top">
      <td className="px-3 py-2 font-medium">
        {name}
        <span className="block text-xs text-muted-foreground">{item.kind === "tool" ? "Tool" : "Material"}</span>
        {error ? <span className="block text-xs text-red-700">{error}</span> : null}
      </td>
      <td className="px-3 py-2 text-xs">{item.toolGroup ? `${item.toolGroup} ${groupName ?? ""}` : ""}</td>
      <td className="px-3 py-2">
        <input
          value={shelf}
          onChange={(e) => setShelf(e.target.value)}
          onBlur={() => {
            if ((item.shelf ?? "") === shelf.trim().toUpperCase()) return;
            startTransition(async () => {
              const res = await saveShelf(item.id, shelf);
              if (!res.ok) setError(res.error);
              router.refresh();
            });
          }}
          placeholder="Not set"
          className="w-24 rounded border px-2 py-1 uppercase placeholder:normal-case"
        />
      </td>
      <td className="px-3 py-2">{item.counted ? item.onHand : <span className="text-muted-foreground">Not counted</span>}</td>
      <td className="px-3 py-2">{item.reserved}</td>
      <td className={`px-3 py-2 ${low || (item.available ?? 0) < 0 ? "font-bold text-red-700" : ""}`}>
        {item.available == null ? <span className="text-muted-foreground">Not counted</span> : item.available}
      </td>
      <td className="px-3 py-2">{item.kind === "tool" ? item.outOnJobs : ""}</td>
      <td className="px-3 py-2">
        <div className="flex items-center gap-1">
          <input value={qty} onChange={(e) => setQty(e.target.value)} inputMode="decimal" className="w-14 rounded border px-2 py-1" placeholder="#" />
          <button type="button" disabled={pending || !qty} onClick={() => stock("count")} className="rounded border px-2 py-1 text-xs font-semibold disabled:opacity-40">
            Count
          </button>
          <button type="button" disabled={pending || !qty} onClick={() => stock("receive")} className="rounded border px-2 py-1 text-xs font-semibold disabled:opacity-40">
            Received
          </button>
        </div>
      </td>
    </tr>
  );
}
