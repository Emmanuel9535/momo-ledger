"use client";

import { FormEvent, Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { useSearchParams } from "next/navigation";
import { Bell, Camera, Megaphone, MapPin, Phone, ShieldCheck } from "lucide-react";
import { createClient } from "@/lib/supabase";

function validPhone(value: string) { return /^(?:\+?[1-9]\d{7,14}|0\d{9})$/.test(value.replace(/[\s()-]/g, "")); }
function validPassword(value: string) { return /^(?=.*[A-Za-z])(?=.*\d).{8,}$/.test(value); }

function AuthForm() {
  const supabase = useMemo(() => createClient(), []);
  const searchParams = useSearchParams();
  const [mode, setMode] = useState(searchParams.get("mode") === "register" ? "register" : searchParams.get("mode") === "recovery" ? "recovery" : "login");
  const [fullName, setFullName] = useState(""); const [phone, setPhone] = useState(""); const [email, setEmail] = useState(""); const [password, setPassword] = useState(""); const [confirmation, setConfirmation] = useState("");
  const [notice, setNotice] = useState<{ type: "error" | "success"; text: string } | null>(null); const [busy, setBusy] = useState(false); const [checkingSession, setCheckingSession] = useState(true);
  useEffect(() => {
    if (searchParams.get("mode")) setMode(searchParams.get("mode")!);
  }, [searchParams]);
  useEffect(() => {
    let active = true;
    async function redirectExistingSession() {
      if (!supabase) { if (active) setCheckingSession(false); return; }
      const requestedMode = searchParams.get("mode");
      if (requestedMode === "recovery" || requestedMode === "reset" || requestedMode === "register") {
        if (active) setCheckingSession(false);
        return;
      }
      const { data } = await supabase.auth.getSession();
      if (!active) return;
      if (data.session) {
        const next = searchParams.get("next");
        const destination = next && next.startsWith("/") && !next.startsWith("//") ? next : "/dashboard";
        window.location.replace(destination);
        return;
      }
      setCheckingSession(false);
    }
    void redirectExistingSession();
    return () => { active = false; };
  }, [searchParams, supabase]);
  const isRegister = mode === "register"; const isRecovery = mode === "recovery"; const isReset = mode === "reset"; const isLogin = !isRegister && !isRecovery && !isReset;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setNotice(null);
    if (!supabase) { setNotice({ type: "error", text: "Authentication is not configured in this environment yet." }); return; }
    if (isRegister) { if (fullName.trim().length < 2) return setNotice({ type: "error", text: "Enter your full name." }); if (!validPhone(phone)) return setNotice({ type: "error", text: "Enter a valid Ghanaian phone number, such as 024 123 4567, or a supported international format." }); if (!validPassword(password)) return setNotice({ type: "error", text: "Use at least 8 characters with at least one letter and one number." }); if (password !== confirmation) return setNotice({ type: "error", text: "Passwords do not match." }); }
    if (isReset && !validPassword(password)) return setNotice({ type: "error", text: "Use at least 8 characters with at least one letter and one number." });
    setBusy(true);
    if (isRegister) { const { data, error } = await supabase.auth.signUp({ email: email.trim(), password, options: { data: { full_name: fullName.trim(), phone: phone.trim() }, emailRedirectTo: `${window.location.origin}/auth/callback?next=/setup` } }); setBusy(false); if (error) { setNotice({ type: "error", text: error.message }); return; } if (data.session) window.location.href = "/setup"; else { setMode("login"); setNotice({ type: "success", text: "Account created. Check your email to verify your address, then log in to continue setup." }); } return; }
    if (isRecovery) { const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: `${window.location.origin}/auth?mode=reset` }); setBusy(false); setNotice(error ? { type: "error", text: error.message } : { type: "success", text: "If an account exists for that email, a password reset link is on its way." }); return; }
    if (isReset) { const { error } = await supabase.auth.updateUser({ password }); setBusy(false); setNotice(error ? { type: "error", text: error.message } : { type: "success", text: "Password updated. You can continue to your workspace." }); if (!error) setTimeout(() => { window.location.href = "/setup"; }, 700); return; }
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password }); setBusy(false); if (error) setNotice({ type: "error", text: error.message }); else window.location.href = "/dashboard";
  }

  if (checkingSession && isLogin) return <main className="grid min-h-screen place-items-center bg-[var(--teal)] text-white"><p className="text-sm">Opening your secure workspace…</p></main>;

  const title = isRegister ? "Create your owner account" : isRecovery ? "Recover your account" : isReset ? "Choose a new password" : "Sign in to MoMo Ledger";
  return <main className="auth-screen min-h-screen overflow-hidden bg-[var(--teal)] text-white"><div className="mx-auto flex min-h-screen w-full max-w-[480px] flex-col px-5 pt-7 sm:px-7"><header className="flex items-center justify-between"><Link href="/" aria-label="MoMo Ledger home" className="flex items-center gap-3 rounded-2xl bg-white/[0.06] p-1 pr-3 transition-colors hover:bg-white/10"><Image src="/momo-ledger-logo.png" alt="MoMo Ledger logo" width={72} height={72} priority className="h-16 w-16 shrink-0 rounded-2xl border border-white/20 object-cover" /><span><strong className="block text-lg font-extrabold tracking-tight">MoMo Ledger</strong><small className="text-xs text-white/65">Ghanaian business control</small></span></Link><button aria-label="Notifications" className="grid h-11 w-11 place-items-center rounded-full border-2 border-[var(--yellow)] text-[var(--yellow)]"><Bell size={22} strokeWidth={1.8} /></button></header>
      <section className="flex flex-1 flex-col items-center justify-center py-10"><p className="self-start text-sm font-medium text-white/70">A calmer way to run your MoMo business.</p><h1 className="mt-2 self-start text-3xl font-extrabold tracking-tight text-white sm:text-4xl">{title}</h1><p className="mt-2 self-start max-w-sm text-sm leading-6 text-white/70">Your transactions. Your records. Your business, organised.</p>
      <div className="mt-8 w-full rounded-[2rem] bg-[var(--teal-dark)] p-4 shadow-[0_18px_40px_rgba(0,35,52,.24)] sm:p-5"><div className="rounded-[1.5rem] bg-white p-5 text-[var(--ink)] sm:p-6"><div className="mx-auto grid h-28 w-28 place-items-center rounded-3xl bg-[#e8f4f7] text-[var(--teal)]"><ShieldCheck size={58} strokeWidth={1.25} /></div><p className="mt-4 text-center text-sm font-semibold text-[var(--muted)]">Your secure workspace</p><p className="mt-1 text-center text-xs text-[var(--muted)]">Access your records safely from any device.</p><div className="mt-5 flex items-center justify-center gap-2 rounded-full bg-[var(--yellow)] px-5 py-3 text-sm font-extrabold text-[var(--teal-dark)]"><Camera size={18} strokeWidth={2} /> Secure sign in</div></div></div>
      <div className="mt-7 w-full rounded-t-[2rem] bg-white px-5 pb-6 pt-7 text-[var(--ink)] shadow-[0_-8px_25px_rgba(0,35,52,.1)] sm:rounded-[2rem] sm:p-7"><div className="flex items-center justify-between"><p className="text-sm font-semibold text-[var(--muted)]">{isLogin ? "Sign in to continue" : isRegister ? "New owner workspace" : "Account support"}</p><span className="rounded-full bg-[#fff7d6] px-3 py-1 text-[10px] font-bold uppercase tracking-[0.12em] text-[#876b00]">Secure</span></div>{notice && <div role="status" className={`mt-4 rounded-xl px-4 py-3 text-sm leading-6 ${notice.type === "error" ? "bg-red-50 text-red-700" : "bg-green-50 text-green-700"}`}>{notice.text}</div>}<form onSubmit={submit} className="mt-5 space-y-3">{isRegister && <><label className="field"><span>Full name</span><input required value={fullName} onChange={e => setFullName(e.target.value)} autoComplete="name" /></label><label className="field"><span>Phone number</span><input required value={phone} onChange={e => setPhone(e.target.value)} placeholder="024 123 4567" autoComplete="tel" /></label></>}{!isReset && <label className="field"><span>Email address</span><input required type="email" value={email} onChange={e => setEmail(e.target.value)} autoComplete="email" /></label>}{(!isRecovery || isReset || isRegister) && <label className="field"><span>{isReset ? "New password" : "Password"}</span><input required type="password" value={password} onChange={e => setPassword(e.target.value)} autoComplete={isRegister ? "new-password" : "current-password"} />{(isRegister || isReset) && <span className="mt-1 block text-xs font-normal text-[var(--muted)]">At least 8 characters, including a letter and a number.</span>}</label>}{isRegister && <label className="field"><span>Confirm password</span><input required type="password" value={confirmation} onChange={e => setConfirmation(e.target.value)} autoComplete="new-password" /></label>}<button disabled={busy} className="primary-button min-h-14 w-full rounded-full text-base uppercase tracking-[0.08em] disabled:cursor-wait disabled:opacity-60">{busy ? "Working…" : isRegister ? "Create account" : isRecovery ? "Send recovery link" : isReset ? "Update password" : "Sign in"}</button></form><div className="mt-4 flex flex-wrap justify-between gap-3 text-sm">{isLogin && <button type="button" onClick={() => { setMode("recovery"); setNotice(null); }} className="font-semibold text-[var(--teal)]">Forgot password?</button>}{!isReset && <button type="button" onClick={() => { setMode(isRegister ? "login" : "register"); setNotice(null); }} className="font-semibold text-[var(--teal)]">{isRegister ? "Already have an account? Sign in" : "Create an owner account"}</button>}{(isRecovery || isReset) && <button type="button" onClick={() => { setMode("login"); setNotice(null); }} className="font-semibold text-[var(--teal)]">Back to sign in</button>}</div><div className="mt-6 border-t border-[var(--line)] pt-5 text-center text-xs leading-5 text-[var(--muted)]">By using MoMo Ledger you agree to our <Link href="/settings" className="font-semibold text-[var(--teal)]">business terms</Link> and privacy policy.</div></div>
    </section><footer className="grid grid-cols-3 gap-3 border-t border-white/10 py-5 text-center"><a href="https://www.google.com/maps/search/mobile+money+agent+near+me" target="_blank" rel="noreferrer" className="flex flex-col items-center gap-2 text-xs font-semibold text-white/75"><span className="grid h-11 w-11 place-items-center rounded-full bg-[var(--yellow)] text-[var(--teal)]"><MapPin size={20} /></span>Find an agent</a><Link href="/settings" className="flex flex-col items-center gap-2 text-xs font-semibold text-white/75"><span className="grid h-11 w-11 place-items-center rounded-full bg-[var(--yellow)] text-[var(--teal)]"><Phone size={20} /></span>Contact us</Link><Link href="/settings" className="flex flex-col items-center gap-2 text-xs font-semibold text-white/75"><span className="grid h-11 w-11 place-items-center rounded-full bg-[var(--yellow)] text-[var(--teal)]"><Megaphone size={20} /></span>Report an issue</Link></footer></div></main>;
}

export default function AuthPage() { return <Suspense fallback={<main className="grid min-h-screen place-items-center bg-[var(--teal)] text-white"><p className="text-sm">Loading secure access…</p></main>}><AuthForm /></Suspense>; }
