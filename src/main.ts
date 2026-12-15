import './style.css';
import { ask, detectProvider, PROVIDER_NAMES } from './ai';
import type { Access, Turn } from './ai/types';
import { loadAccess, saveAccess, forgetAccess, isStored, mask } from './secret';
import { renderMarkdown } from './markdown';

/* ------------------------------------------------------------------ state */

const CHAT_KEY = 'ak-technik-ki.chat';
let turns: Turn[] = (() => {
  try {
    return JSON.parse(localStorage.getItem(CHAT_KEY) ?? '[]') as Turn[];
  } catch {
    return [];
  }
})();
let access: Access | null = null;
let busy: AbortController | null = null;
let error: string | null = null;
let startedAt = 0;

const saveChat = () => localStorage.setItem(CHAT_KEY, JSON.stringify(turns.slice(-100)));

/* ------------------------------------------------------------------ helpers */

const h = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> & Record<string, unknown> = {}, ...kids: (Node | string | null | false)[]) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v as EventListener);
    else if (k === 'className') el.className = String(v);
    else if (k === 'html') el.innerHTML = String(v);
    else if (k.startsWith('data-') || k.startsWith('aria-') || k === 'role') el.setAttribute(k, String(v));
    else (el as unknown as Record<string, unknown>)[k] = v;
  }
  for (const c of kids) if (c) el.append(c);
  return el;
};

/* ------------------------------------------------------------------ layout */

const app = document.getElementById('app')!;
const chip = h('span', { className: 'chip', 'data-testid': 'status-chip' });
const list = h('div', { className: 'wrap' });
const main = h('main', {}, list);
const input = h('textarea', { rows: 1, placeholder: 'Nachricht an die KI …', 'aria-label': 'Nachricht' });
const sendBtn = h('button', { className: 'send', 'aria-label': 'Senden', textContent: 'Senden' });

app.append(
  h(
    'header',
    {},
    h('img', { className: 'logo', src: './icon.svg', alt: '' }),
    h('h1', { textContent: 'AK-Technik KI' }),
    chip,
    h('button', { className: 'icon-btn', 'aria-label': 'Neuer Chat', title: 'Neuer Chat', textContent: '＋', onclick: newChat }),
    h('button', { className: 'icon-btn', 'aria-label': 'Einstellungen', title: 'API-Schlüssel', textContent: '⚙︎', onclick: () => openSettings() }),
  ),
  main,
  h('footer', {}, h('div', { className: 'composer' }, input, sendBtn)),
);

/* ------------------------------------------------------------------ chat */

function render() {
  list.replaceChildren();
  if (!turns.length && !busy) {
    list.append(
      h(
        'div',
        { className: 'empty' },
        h('img', { src: './icon.svg', alt: '', width: 64, height: 64 }),
        h('h2', { textContent: 'Wie kann ich helfen?' }),
        h('p', { textContent: access ? `Verbunden mit ${PROVIDER_NAMES[access.provider]}.` : 'Trag zuerst oben bei ⚙︎ deinen API-Schlüssel ein.' }),
        h(
          'div',
          { className: 'suggest' },
          ...['Erkläre mir, wie eine Solaranlage funktioniert', 'Schreib eine kurze E-Mail an einen Kunden', 'Gib mir 5 Ideen für ein Technik-Projekt'].map((s) =>
            h('button', { textContent: s, onclick: () => send(s) }),
          ),
        ),
      ),
    );
  }
  turns.forEach((t, i) => {
    const bubble = h('div', { className: 'bubble' });
    if (t.role === 'user') bubble.textContent = t.text;
    else bubble.innerHTML = renderMarkdown(t.text);
    const row = h('div', { className: `msg ${t.role === 'user' ? 'user' : 'bot'}`, 'data-testid': t.role === 'user' ? 'msg-user' : 'msg-bot' });
    if (t.role === 'assistant') {
      const col = h('div', {}, bubble, h('div', { className: 'tools' }, h('button', { textContent: 'Kopieren', onclick: (e: Event) => copy(t.text, e.target as HTMLButtonElement) }), i === turns.length - 1 ? h('button', { textContent: 'Neu antworten', onclick: regenerate }) : null));
      row.append(col);
    } else row.append(bubble);
    list.append(row);
  });
  if (busy) {
    list.append(h('div', { className: 'msg bot', 'data-testid': 'thinking' }, h('div', { className: 'bubble' }, h('span', { className: 'typing' }, h('span'), h('span'), h('span'), h('small', { className: 'elapsed', textContent: '' })))));
  }
  if (error) {
    list.append(
      h('div', { className: 'msg bot error', 'data-testid': 'error' }, h('div', {}, h('div', { className: 'bubble', textContent: error }), h('div', { className: 'tools' }, h('button', { textContent: 'Erneut versuchen', onclick: retry }), h('button', { textContent: 'Schlüssel prüfen', onclick: () => openSettings() })))),
    );
  }
  sendBtn.textContent = busy ? 'Stopp' : 'Senden';
  sendBtn.classList.toggle('stop', !!busy);
  sendBtn.setAttribute('aria-label', busy ? 'Stopp' : 'Senden');
  main.scrollTop = main.scrollHeight;
}

function updateChip() {
  chip.textContent = access ? `${PROVIDER_NAMES[access.provider]}${access.model ? ' · ' + access.model : ''}` : 'Kein Schlüssel';
  chip.classList.toggle('ok', !!access);
}

async function copy(text: string, btn: HTMLButtonElement) {
  try {
    await navigator.clipboard.writeText(text);
    btn.textContent = 'Kopiert ✓';
  } catch {
    btn.textContent = 'Kopieren nicht erlaubt';
  }
  setTimeout(() => (btn.textContent = 'Kopieren'), 1600);
}

async function run() {
  if (!access) {
    error = 'Es ist noch kein API-Schlüssel eingetragen.';
    render();
    openSettings();
    return;
  }
  const ctl = new AbortController();
  busy = ctl;
  error = null;
  startedAt = Date.now();
  render();
  const a = access;
  try {
    const answer = await ask(a, turns, ctl.signal, async (model) => {
      // remember the model that worked, so the next question goes there directly
      if (a.model !== model) {
        a.model = model;
        await saveAccess(a, await isStored());
        updateChip();
      }
    });
    if (busy !== ctl) return;
    turns.push({ role: 'assistant', text: answer });
    saveChat();
  } catch (e) {
    if (busy !== ctl) return;
    error = ctl.signal.aborted ? 'Abgebrochen.' : (e as Error).message || 'Unbekannter Fehler.';
  } finally {
    if (busy === ctl) busy = null;
    render();
  }
}

function send(text: string) {
  const t = text.trim();
  if (!t || busy) return;
  turns.push({ role: 'user', text: t });
  saveChat();
  input.value = '';
  autosize();
  void run();
}

function retry() {
  if (turns.length && turns[turns.length - 1].role === 'user') void run();
}

function regenerate() {
  if (busy) return;
  if (turns.length && turns[turns.length - 1].role === 'assistant') turns.pop();
  saveChat();
  void run();
}

function newChat() {
  busy?.abort();
  busy = null;
  turns = [];
  error = null;
  saveChat();
  render();
  input.focus();
}

function autosize() {
  input.style.height = 'auto';
  input.style.height = `${Math.min(input.scrollHeight, window.innerHeight * 0.4)}px`;
}

sendBtn.addEventListener('click', () => {
  if (busy) {
    busy.abort();
    return;
  }
  send(input.value);
});
input.addEventListener('input', autosize);
input.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    send(input.value);
  }
});
// live seconds while the AI thinks
setInterval(() => {
  const el = list.querySelector('.elapsed');
  if (el && busy) el.textContent = `${Math.round((Date.now() - startedAt) / 1000)} s`;
}, 500);

/* ------------------------------------------------------------------ settings (API key) */

function openSettings() {
  const dlg = h('dialog', { 'aria-label': 'API-Schlüssel' }) as HTMLDialogElement;
  let remember = true;
  const keyInput = h('input', { type: 'password', autocomplete: 'off', placeholder: 'API-Schlüssel einfügen (AQ.… / AIza… / sk-…)', 'aria-label': 'API-Schlüssel' });
  const detected = h('div', { className: 'detected', 'data-testid': 'detected' });
  const status = h('div', { className: 'status', 'data-testid': 'key-status' });
  const segOn = h('button', { className: 'on', textContent: 'Verschlüsselt speichern' });
  const segOff = h('button', { textContent: 'Nur diese Sitzung' });
  segOn.onclick = () => ((remember = true), segOn.classList.add('on'), segOff.classList.remove('on'));
  segOff.onclick = () => ((remember = false), segOff.classList.add('on'), segOn.classList.remove('on'));
  keyInput.addEventListener('input', () => {
    const p = detectProvider(keyInput.value);
    detected.textContent = keyInput.value.trim() ? (p ? `✓ Erkannt: ${PROVIDER_NAMES[p]}` : 'Anbieter nicht erkannt – Gemini (AQ./AIza), OpenAI (sk-) oder Claude (sk-ant-)') : '';
    detected.style.color = p ? '' : 'var(--err)';
  });

  const saveAndTest = async () => {
    const k = keyInput.value.trim();
    const p = detectProvider(k);
    if (!k && !access) return void ((status.className = 'status err'), (status.textContent = 'Bitte einen Schlüssel einfügen.'));
    if (k && !p) return void ((status.className = 'status err'), (status.textContent = 'Diesen Schlüssel kenne ich nicht. Erwartet: AQ.… oder AIza… (Gemini), sk-… (OpenAI), sk-ant-… (Claude).'));
    if (k) {
      access = { provider: p!, key: k };
      await saveAccess(access, remember);
      keyInput.value = '';
      detected.textContent = '';
      updateChip();
      render();
    }
    await test();
  };

  const test = async () => {
    if (!access) return;
    status.className = 'status';
    const t0 = Date.now();
    const tick = setInterval(() => (status.textContent = `Verbindung wird geprüft … ${Math.round((Date.now() - t0) / 1000)} s`), 500);
    status.textContent = 'Verbindung wird geprüft …';
    const ctl = new AbortController();
    const stop = setTimeout(() => ctl.abort(), 60_000);
    const a = access;
    try {
      const answer = await ask(a, [{ role: 'user', text: 'Antworte nur mit dem Wort: Bereit' }], ctl.signal, async (model) => {
        if (a.model !== model) {
          a.model = model;
          await saveAccess(a, await isStored());
        }
      });
      status.className = 'status ok';
      status.textContent = `✓ Verbindung klappt (${((Date.now() - t0) / 1000).toFixed(1)} s, ${a.model ?? ''}) – Antwort: „${answer.slice(0, 40)}“`;
      updateChip();
    } catch (e) {
      status.className = 'status err';
      status.textContent = ctl.signal.aborted ? 'Nach 60 Sekunden keine Antwort – bitte später noch einmal testen.' : (e as Error).message;
    } finally {
      clearInterval(tick);
      clearTimeout(stop);
    }
  };

  const current = access
    ? h('p', { 'data-testid': 'current-key' }, `Aktuell: ${PROVIDER_NAMES[access.provider]} · ${mask(access.key)}${access.model ? ` · Modell ${access.model}` : ''}`)
    : null;

  dlg.append(
    h(
      'div',
      { className: 'sheet' },
      h('h2', { textContent: 'API-Schlüssel' }),
      h('p', { textContent: 'Füge deinen Schlüssel ein – der Anbieter wird automatisch erkannt, das Modell sucht die App selbst aus. Gemini-Schlüssel gibt es kostenlos auf aistudio.google.com.' }),
      current,
      keyInput,
      detected,
      h('div', { className: 'seg', role: 'radiogroup', 'aria-label': 'Speichern' }, segOn, segOff),
      h('p', { className: 'small', textContent: 'Der Schlüssel bleibt auf diesem Gerät (verschlüsselt mit AES-GCM) und wird nur an den jeweiligen Anbieter gesendet – er steht nirgends im Code dieser Webseite.' }),
      status,
      h(
        'div',
        { className: 'row' },
        access ? h('button', { className: 'btn danger', textContent: 'Schlüssel löschen', onclick: async () => { await forgetAccess(); access = null; updateChip(); render(); dlg.close(); } }) : null,
        access ? h('button', { className: 'btn', textContent: 'Testen', onclick: () => void test() }) : null,
        h('button', { className: 'btn', textContent: 'Schließen', onclick: () => dlg.close() }),
        h('button', { className: 'btn primary', textContent: 'Speichern & testen', onclick: () => void saveAndTest() }),
      ),
    ),
  );
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal();
  keyInput.focus();
}

/* ------------------------------------------------------------------ start */

void (async () => {
  access = await loadAccess();
  updateChip();
  render();
  if (!access) openSettings();
  else input.focus();
})();
