import { initializeApp } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js";
import { getAuth, setPersistence, inMemoryPersistence, GoogleAuthProvider, signInWithPopup, signInWithEmailAndPassword,
  createUserWithEmailAndPassword, sendEmailVerification, sendPasswordResetEmail, signOut } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";

const node = id => document.getElementById(id);
const message = node("message");
const params = new URLSearchParams(location.hash.slice(1));
const ticket = params.get("ticket");
const preferred = params.get("method");
history.replaceState(null, "", location.pathname);
let creating = false;
if (!/^[0-9a-f]{48}$/.test(ticket ?? "")) message.textContent = "Open sign-in from Swara to connect this device.";
else void setup().catch(() => { message.textContent = "Sign-in is unavailable. Return to Swara and try again later."; });

async function setup() {
  const response = await fetch("./config.json", { cache: "no-store" });
  if (!response.ok) throw new Error();
  const auth = getAuth(initializeApp(await response.json()));
  await setPersistence(auth, inMemoryPersistence);
  node("choices").hidden = false;
  message.textContent = "";
  node(preferred === "email" ? "email" : "google").focus();
  function showForm() {
    node("submit").textContent = creating ? "Create account with email" : "Sign in with email";
    node("switch").textContent = creating ? "Back to sign in" : "Create an account";
    node("password").autocomplete = creating ? "new-password" : "current-password";
    node("password").minLength = creating ? 12 : 1;
  }
  async function perform(action) {
    const buttons = [...document.querySelectorAll("button")];
    buttons.forEach(button => { button.disabled = true; });
    message.textContent = "Working…";
    try { await action(); }
    catch (error) {
      const messages = {
        "auth/invalid-credential": "The email or password did not match.",
        "auth/popup-blocked": "Your browser blocked the Google sign-in window. Allow popups and try again.",
        "auth/popup-closed-by-user": "The Google sign-in window was closed. Try again.",
        "auth/account-exists-with-different-credential": "This email already uses another sign-in method. Try that method.",
        "auth/email-already-in-use": "This email already has an account. Sign in or reset your password.",
        "auth/weak-password": "Choose a longer password.",
        "auth/too-many-requests": "Too many attempts. Try again later.",
      };
      message.textContent = messages[error.code] ?? (error.code ? "Sign-in failed. Try again." : error.message);
    } finally { buttons.forEach(button => { button.disabled = false; }); }
  }
  async function finish(user) {
    if (!user.emailVerified) {
      await sendEmailVerification(user);
      await signOut(auth);
      creating = false;
      showForm();
      message.textContent = "Check your inbox, verify your address, then sign in here. Start again from Swara if this page expires.";
      return;
    }
    const result = await fetch("./complete", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ticket, idToken: await user.getIdToken() }) });
    const data = await result.json();
    if (!result.ok) throw new Error(data.error);
    await signOut(auth);
    node("choices").hidden = true;
    message.textContent = "You’re signed in. Return to Swara to finish.";
  }
  node("google").onclick = () => void perform(async () => finish((await signInWithPopup(auth, new GoogleAuthProvider())).user));
  node("email-form").onsubmit = event => {
    event.preventDefault();
    void perform(async () => {
      const method = creating ? createUserWithEmailAndPassword : signInWithEmailAndPassword;
      await finish((await method(auth, node("email").value.trim(), node("password").value)).user);
      node("password").value = "";
    });
  };
  node("switch").onclick = () => { creating = !creating; showForm(); };
  node("reset").onclick = () => {
    const email = node("email");
    if (!email.reportValidity()) return;
    void perform(async () => {
      await sendPasswordResetEmail(auth, email.value.trim()).catch(error => { if (error.code !== "auth/user-not-found") throw error; });
      message.textContent = "If an account exists for this address, check your inbox for a password reset link.";
    });
  };
}
