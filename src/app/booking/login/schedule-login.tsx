"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { loginSchedulePartner } from "@/lib/actions/partner-schedule-actions";

const input =
  "w-full rounded-xl border border-neutral-300 bg-white px-4 py-3 text-base text-neutral-900 outline-none focus:border-neutral-500";

export function ScheduleLogin() {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    start(async () => {
      const res = await loginSchedulePartner(username, password);
      if (res.ok) router.push("/booking/partner");
      else setError(res.message);
    });
  }

  return (
    <main className="mx-auto w-full max-w-sm px-4 pt-16">
      <form onSubmit={submit} className="space-y-3 rounded-2xl bg-white p-5 shadow-sm">
        <h1 className="text-2xl font-bold text-neutral-900">Your schedule</h1>
        <p className="text-sm text-neutral-600">Log in to see your bookings.</p>
        <input className={input} placeholder="Username" autoComplete="username" autoCapitalize="none" value={username} onChange={(e) => setUsername(e.target.value)} />
        <input className={input} placeholder="Password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        {error && <p className="text-sm text-red-600">{error}</p>}
        <button type="submit" disabled={pending || !username || !password} className="w-full rounded-xl bg-neutral-900 py-3 text-lg font-bold text-white disabled:opacity-50">
          {pending ? "Checking…" : "Log in"}
        </button>
      </form>
    </main>
  );
}
