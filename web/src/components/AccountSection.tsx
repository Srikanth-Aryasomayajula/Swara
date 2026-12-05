import { useEffect, useState } from "react";
import { cancelSignIn, endAccount, freshProfile, saveProfile, startSignIn, syncAccount, useAccount, type Profile } from "../lib/account";
import { openAccountBrowser } from "../lib/api";

const empty: Profile = { name: "", lastName: "", age: null, gender: "", photo: "" };
const field = "w-full rounded-lg bg-surface-3 px-3 py-2";
const action = "rounded-full bg-surface-3 px-3 py-2 text-sm disabled:opacity-50";
async function avatar(file: File) {
  if (!["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"].includes(file.type) || file.size > 12_000_000) {
    throw new Error("Choose a supported image under 12 MB.");
  }
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 192;
    const side = Math.min(image.naturalWidth, image.naturalHeight);
    canvas.getContext("2d")?.drawImage(image, (image.naturalWidth - side) / 2, (image.naturalHeight - side) / 2, side, side, 0, 0, 192, 192);
    return canvas.toDataURL("image/jpeg", 0.83);
  } finally { URL.revokeObjectURL(url); }
}

export function AccountSection() {
  const { session, status, busy, needsChoice, attempt, authStatus } = useAccount();
  const [form, setForm] = useState<Profile>(session?.profile ?? empty);
  const [message, setMessage] = useState("");
  const [working, setWorking] = useState(false);
  const [deleting, setDeleting] = useState(false);
  useEffect(() => { void freshProfile().catch(() => {}); }, []);
  useEffect(() => { setForm(session?.profile ?? empty); }, [session]);
  async function run(action: () => Promise<void>) {
    setWorking(true);
    setMessage("");
    try { await action(); }
    catch (error) { setMessage((error as Error).message); }
    finally { setWorking(false); }
  }
  return <section className="grid gap-3 rounded-xl bg-surface-2 p-3">
    <h3 className="font-semibold">Swara account</h3>
    {!session && <>
      <p className="text-sm text-fg-2">Sign in to sync your library, or keep listening as a guest.</p>
      {attempt ? <div className="flex flex-wrap gap-2">
        <button type="button" className={action} onClick={() => void run(() => openAccountBrowser(attempt.url))}>Open sign-in page</button>
        <button type="button" className={action} onClick={cancelSignIn}>Cancel sign-in</button>
      </div> : <div className="flex flex-wrap gap-2">
        <button type="button" className={action} disabled={working} onClick={() => void run(() => startSignIn("google"))}>Continue with Google</button>
        <button type="button" className={action} disabled={working} onClick={() => void run(() => startSignIn("email"))}>Sign in with email</button>
      </div>}
      {!message && authStatus && <p className="text-sm" role="status">{authStatus}</p>}
    </>}
    {session && <form className="grid gap-2 text-sm" onSubmit={event => {
      event.preventDefault();
      void run(async () => { await saveProfile(form); setMessage("Profile saved."); await syncAccount(); });
    }}>
      {!session.profile.name && <p>Add your first name to finish setting up sync.</p>}
        <label>First name<input className={field} value={form.name} required maxLength={100} onChange={event => setForm({ ...form, name: event.target.value })} /></label>
        <label>Last name<input className={field} value={form.lastName} maxLength={100} onChange={event => setForm({ ...form, lastName: event.target.value })} /></label>
        <label>Age<input className={field} type="number" min={1} max={130} value={form.age ?? ""} onChange={event => setForm({ ...form, age: event.target.valueAsNumber || null })} /></label>
        <label>Gender<select className={field} value={form.gender} onChange={event => setForm({ ...form, gender: event.target.value })}>
          <option value="">Select (optional)</option>
          {["Woman", "Man", "Nonbinary", "Prefer not to say"].map(value => <option key={value}>{value}</option>)}
        </select></label>
        {form.photo && <div className="flex items-center gap-2"><img className="size-12 rounded-full object-cover" alt="Profile photo" src={form.photo} />
          <button type="button" className={action} onClick={() => setForm({ ...form, photo: "" })}>Remove photo</button></div>}
        <label>Avatar<input className="block max-w-full" type="file" accept="image/*" onChange={event => {
          const file = event.target.files?.[0];
          if (file) void run(async () => { const photo = await avatar(file); setForm(current => ({ ...current, photo })); });
        }} /></label>
      <button className={action} disabled={working || busy}>Save profile</button>
    </form>}
    {session && <>
      <p className="text-sm" role="status">{busy ? "Syncing…" : status}</p>
      <div className="flex flex-wrap gap-2">
        {needsChoice ? <>
          <button className={action} disabled={busy || working} onClick={() => void syncAccount("device")}>Use this device</button>
          <button className={action} disabled={busy || working} onClick={() => void syncAccount("cloud")}>Use cloud copy</button>
          <button className={action} disabled={busy || working} onClick={() => void syncAccount("merge")}>Combine both</button>
          <p className="text-xs text-fg-2">Using one copy replaces the other. Combining keeps tracks and playlists from both copies.</p>
        </> : <button className={action} disabled={busy || working} onClick={() => void syncAccount()}>Sync now</button>}
        <button className={action} disabled={busy || working} onClick={() => void run(() => endAccount())}>Sign out</button>
        <button className={action} disabled={busy || working} onClick={() => { setDeleting(!deleting); }}>Delete cloud data…</button>
      </div>
      {deleting && <div className="grid gap-2 rounded-lg border border-line p-2 text-sm">
        <p>Delete your profile and synced library from Swara’s cloud storage? Your Google or email sign-in can be used to create a fresh profile later.</p>
        <button className={action} disabled={working || busy} onClick={() => void run(async () => { await endAccount(true); setDeleting(false); })}>Delete synced data</button>
        <button className={action} onClick={() => setDeleting(false)}>Cancel</button>
      </div>}
    </>}
    {message && <p className="text-sm" role="status">{message}</p>}
  </section>;
}
