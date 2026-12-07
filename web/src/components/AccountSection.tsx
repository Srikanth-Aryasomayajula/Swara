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
  const [draft, setForm] = useState<Profile | null>(null);
  const [message, setMessage] = useState("");
  const [working, setWorking] = useState(false);
  const [deleting, setDeleting] = useState(false);
  useEffect(() => { void freshProfile().catch(() => {}); }, []);
  useEffect(() => { setForm(null); }, [session?.id]);
  const profile = session?.profile ?? empty;
  const form = draft ?? profile;
  const complete = Boolean(profile.name && profile.lastName && profile.age);
  const editing = !complete || draft !== null;
  async function run(action: () => Promise<void>) {
    setWorking(true);
    setMessage("");
    try { await action(); }
    catch (error) { setMessage((error as Error).message); }
    finally { setWorking(false); }
  }
  return <section className="grid gap-3 rounded-xl bg-surface-2 p-3">
    <h3 className="font-semibold">{session ? "Your profile" : "Swara account"}</h3>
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
    {session && <div className="grid gap-1 text-sm text-fg-2">
      {session.email && <p>Signed in as <strong className="text-fg">{session.email}</strong></p>}
      {session.method && <p>Sign-in method · {session.method === "google" ? "Google" : "Swara email and password"}</p>}
      {!session.email && <p>Sign out and sign back in to show your email and sign-in method on this device.</p>}
    </div>}
    {session && !editing && <div className="grid gap-2 text-sm">
      {profile.photo && <img className="size-12 rounded-full object-cover" alt="Profile photo" src={profile.photo} />}
      <dl className="grid grid-cols-2 gap-2">
        <div><dt className="text-fg-2">First name</dt><dd className="break-words">{profile.name}</dd></div>
        <div><dt className="text-fg-2">Last name</dt><dd className="break-words">{profile.lastName}</dd></div>
        <div><dt className="text-fg-2">Age</dt><dd>{profile.age}</dd></div>
        <div><dt className="text-fg-2">Gender</dt><dd>{profile.gender || "—"}</dd></div>
      </dl>
      <button type="button" className={action} disabled={working || busy} onClick={() => setForm(profile)}>Edit Profile</button>
    </div>}
    {session && editing && <form className="grid gap-2 text-sm" onSubmit={event => {
      event.preventDefault();
      void run(async () => { await saveProfile(form); setForm(null); setMessage("Profile saved."); await syncAccount(); });
    }}>
      {!session.profile.name && <p>Add your first name to finish setting up sync.</p>}
        <label>First name *<input className={field} value={form.name} required maxLength={100} onChange={event => setForm({ ...form, name: event.target.value })} /></label>
        <label>Last name *<input className={field} required value={form.lastName} maxLength={100} onChange={event => setForm({ ...form, lastName: event.target.value })} /></label>
        <label>Age *<input className={field} type="number" required min={1} max={130} value={form.age ?? ""} onChange={event => setForm({ ...form, age: event.target.valueAsNumber || null })} /></label>
        <label>Gender<select className={field} value={form.gender} onChange={event => setForm({ ...form, gender: event.target.value })}>
          <option value="">Select (optional)</option>
          {["Woman", "Man", "Nonbinary", "Prefer not to say"].map(value => <option key={value}>{value}</option>)}
        </select></label>
        {form.photo && <div className="flex items-center gap-2"><img className="size-12 rounded-full object-cover" alt="Profile photo" src={form.photo} />
          <button type="button" className={action} onClick={() => setForm({ ...form, photo: "" })}>Remove photo</button></div>}
        <label>Avatar<input className="block max-w-full" type="file" accept="image/*" onChange={event => {
          const file = event.target.files?.[0];
          if (file) void run(async () => { const photo = await avatar(file); setForm(current => ({ ...(current ?? form), photo })); });
        }} /></label>
      <div className="flex flex-wrap gap-2">
        <button className={action} disabled={working || busy}>Save Profile</button>
        {complete && <button type="button" className={action} disabled={working} onClick={() => setForm(null)}>Cancel</button>}
      </div>
    </form>}
    {session && <>
      <p className="text-sm" role="status">{busy ? "Syncing…" : status}</p>
      <div className="flex flex-wrap gap-2">
        <button className={action} disabled={busy || working || !session.profile.name} onClick={() => void syncAccount("device")}>Save to Cloud</button>
        <button className={action} disabled={busy || working || !session.profile.name} onClick={() => void syncAccount("cloud")}>Import from Cloud</button>
        {needsChoice && <button className={action} disabled={busy || working} onClick={() => void syncAccount("merge")}>Combine both</button>}
        <p className="basis-full text-xs text-fg-2">Saving replaces the cloud copy. Importing replaces this device’s library.</p>
        <button className={action} disabled={busy || working} onClick={() => void run(() => endAccount())}>Sign out</button>
        <button className={action} disabled={busy || working} onClick={() => { setDeleting(!deleting); }}>Delete cloud data…</button>
      </div>
      {deleting && <div className="grid gap-2 rounded-lg border border-line p-2 text-sm">
        <p>Delete your profile and synced library from Swara’s cloud storage? Your Google or email sign-in can be used to create a fresh profile later.</p>
        <button className={action} disabled={working || busy} onClick={() => void run(async () => { await endAccount(true); setDeleting(false); })}>Delete synced data</button>
        <button className={action} onClick={() => setDeleting(false)}>Cancel</button>
      </div>}
    </>}
    {session && <details open={authStatus === "Your account is ready."} className="rounded-lg bg-surface-1 px-3 py-2 text-sm">
      <summary className="cursor-pointer font-medium">Getting started</summary>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-fg-2">
        <li>Go to Search to find songs, albums, and podcasts.</li>
        <li>Open Library to create a playlist or import an existing one.</li>
        <li>Choose Save to Cloud to upload your library, or Import from Cloud to bring it to this device.</li>
      </ul>
    </details>}
    {message && <p className="text-sm" role="status">{message}</p>}
  </section>;
}
