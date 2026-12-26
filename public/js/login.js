// Email one-time-code sign-in / sign-up modal. Resolves true once a token is stored.
import { openSheet, icon, esc, toast } from './ui.js';
import { api } from './api.js';
import { afterAuth } from './state.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function mapErr(err, fallback) {
  if (err && err.status === 429) return 'Too many attempts — wait a minute and try again.';
  const m = err && err.message ? String(err.message) : '';
  if (/code|invalid|incorrect|expired/i.test(m)) return 'That code is incorrect or expired. Try again or resend it.';
  if (/email/i.test(m)) return 'That email was rejected. Check the address and try again.';
  return m && m.length < 120 ? m : fallback;
}

export function openLogin({ reason = '', onDone = null } = {}) {
  return new Promise((resolve) => {
    let finished = false;
    let email = '';
    const finish = (ok) => {
      if (finished) return;
      finished = true;
      sheet.close();
      resolve(ok);
    };
    const html = `<div class="auth">
      <button class="iconbtn plain auth-close" data-act="close" aria-label="Close">${icon('close', 20)}</button>
      <div class="auth-logo">${icon('play', 28)}</div>

      <div class="auth-step" data-step="1">
        <h2>Sign in or sign up</h2>
        <p class="auth-sub">${reason ? esc(reason) : 'Enter your email and we\u2019ll send a one-time sign-in code. New accounts get <b>80 coins</b>.'}</p>
        <label class="field"><span>Email</span>
          <input data-el="email" type="email" inputmode="email" autocomplete="email" placeholder="you@example.com" spellcheck="false" autocapitalize="off">
        </label>
        <div class="form-err" data-el="err1" hidden></div>
        <button class="btn-primary wide" data-act="send">Send code</button>
        <p class="form-note">No password. One code sent to your inbox. Zero ads on this site — every locked episode unlocks free.</p>
      </div>

      <div class="auth-step" data-step="2" hidden>
        <h2>Check your email</h2>
        <p class="auth-sub">We sent a sign-in code to <b data-el="email2"></b>.<br>It usually lands within a minute — check spam if you don\u2019t see it.</p>
        <label class="field"><span>Sign-in code</span>
          <input data-el="code" inputmode="numeric" autocomplete="one-time-code" maxlength="8" placeholder="Enter code" spellcheck="false">
        </label>
        <div class="form-err" data-el="err2" hidden></div>
        <button class="btn-primary wide" data-act="verify">Sign in</button>
        <button class="btn-ghost resend" data-act="resend">Resend code</button>
        <button class="btn-ghost resend" data-act="change" style="margin-top:0">Use a different email</button>
      </div>
    </div>`;

    const sheet = openSheet({
      html, center: true,
      onClose() { if (!finished) { finished = true; resolve(false); } },
      onMount(el) {
        const step1 = el.querySelector('[data-step="1"]');
        const step2 = el.querySelector('[data-step="2"]');
        const emailIn = el.querySelector('[data-el="email"]');
        const codeIn = el.querySelector('[data-el="code"]');
        const err1 = el.querySelector('[data-el="err1"]');
        const err2 = el.querySelector('[data-el="err2"]');
        const sendBtn = el.querySelector('[data-act="send"]');
        const verifyBtn = el.querySelector('[data-act="verify"]');
        const email2 = el.querySelector('[data-el="email2"]');

        const showErr = (node, msg) => { node.textContent = msg; node.hidden = !msg; };
        const busy = (btn, on, label) => {
          if (on) { btn.dataset.label = btn.textContent; btn.textContent = label; btn.disabled = true; }
          else { btn.textContent = btn.dataset.label || btn.textContent; btn.disabled = false; }
        };

        setTimeout(() => emailIn.focus(), 60);

        async function send() {
          const em = emailIn.value.trim();
          if (!EMAIL_RE.test(em)) { showErr(err1, 'Enter a valid email address (like name@gmail.com).'); emailIn.focus(); return; }
          showErr(err1, '');
          busy(sendBtn, true, 'Sending\u2026');
          try {
            await api.sendCode(em);
            email = em;
            email2.textContent = em;
            step1.hidden = true;
            step2.hidden = false;
            showErr(err2, '');
            codeIn.value = '';
            setTimeout(() => codeIn.focus(), 60);
          } catch (err) {
            showErr(err1, mapErr(err, 'Could not send the code. Check your connection and try again.'));
          } finally {
            busy(sendBtn, false);
          }
        }

        async function verify() {
          const code = codeIn.value.replace(/[^0-9a-zA-Z]/g, '').trim();
          if (code.length < 4) { showErr(err2, 'Enter the code from the email.'); codeIn.focus(); return; }
          showErr(err2, '');
          busy(verifyBtn, true, 'Signing in\u2026');
          try {
            const auth = await api.authenticate(email, code);
            if (!auth || !auth.token) throw new Error('No token returned');
            const me = await afterAuth(auth);
            const isNew = auth.created === true || (me && Number(me.coins) >= 80 && auth.created);
            toast(isNew ? 'Welcome! Account created — 80 coins added' : 'Signed in');
            if (onDone) { try { onDone(me); } catch {} }
            finish(true);
          } catch (err) {
            showErr(err2, mapErr(err, 'Sign-in failed. Try again.'));
            busy(verifyBtn, false);
          }
        }

        async function resend() {
          showErr(err2, '');
          try {
            await api.sendCode(email);
            toast('New code sent');
          } catch (err) {
            showErr(err2, mapErr(err, 'Could not resend the code.'));
          }
        }

        sendBtn.addEventListener('click', send);
        verifyBtn.addEventListener('click', verify);
        el.querySelector('[data-act="resend"]').addEventListener('click', resend);
        el.querySelector('[data-act="change"]').addEventListener('click', () => {
          step2.hidden = true; step1.hidden = false; showErr(err2, ''); showErr(err1, '');
          setTimeout(() => emailIn.focus(), 40);
        });
        el.querySelector('[data-act="close"]').addEventListener('click', () => finish(false));
        emailIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') send(); });
        codeIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') verify(); });
      },
    });
  });
}
