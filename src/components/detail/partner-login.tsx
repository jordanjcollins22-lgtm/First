"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { loginDetailPartner, startDetailDemo } from "@/lib/actions/public-detail-actions";
import { ApexHeader, GOLD, GOLD_TEXT, Panel } from "@/components/detail/apex-ui";

const input = "w-full rounded-lg border bg-black px-3 py-3 text-base text-white placeholder:text-white/40 focus:outline-none";
const inputStyle = { borderColor: "rgba(233,191,79,0.55)" };

/** Username and password, in Apex's black and gold. */
export function PartnerLogin() {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    start(async () => {
      const res = await loginDetailPartner(username, password);
      if (res.ok) router.push("/detail/partner");
      else setError(res.message);
    });
  }

  function demo() {
    start(async () => {
      await startDetailDemo();
      router.push("/detail/partner");
    });
  }

  return (
    <div className="min-h-screen w-full" style={{ background: "#000" }}>
      <main className="mx-auto w-full max-w-md px-3 pb-16 pt-4 text-white" style={{ fontFamily: "system-ui, -apple-system, Segoe UI, sans-serif" }}>
        <ApexHeader right="QUOTES" sub="Team login" />
        <Panel className="mt-8">
          <form onSubmit={submit} className="space-y-3">
            <div className="text-xl font-black uppercase" style={{ color: GOLD_TEXT }}>
              Log in
            </div>
            <input className={input} style={inputStyle} placeholder="Username" autoComplete="username" autoCapitalize="none" value={username} onChange={(e) => setUsername(e.target.value)} />
            <input className={input} style={inputStyle} placeholder="Password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
            {error && <p className="text-sm text-red-400">{error}</p>}
            <button type="submit" disabled={pending || !username || !password} className="w-full rounded-xl py-4 text-lg font-black uppercase text-black disabled:opacity-50" style={{ background: GOLD }}>
              {pending ? "Checking…" : "Log in"}
            </button>
          </form>
        </Panel>
        <p className="mt-6 text-center text-sm text-white/50">
          Just looking?{" "}
          <button type="button" onClick={demo} disabled={pending} className="underline" style={{ color: GOLD_TEXT }}>
            Try the demo
          </button>{" "}
          (made-up quotes, nothing saved).
        </p>
      </main>
    </div>
  );
}
