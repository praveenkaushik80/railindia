// RailIndia chat, browser side.
//
// The assistant runs on the RailIndia server with the platform's built-in AI, so visitors
// need no API key. This module posts the conversation to /api/chat and renders the
// server-sent event stream: tool activity, streamed answer text, and map actions.

import { t, getLang } from '/i18n.js?v=2026-12-01a';

const $ = (id) => document.getElementById(id);
const app = window.railIndia; // map helpers exposed by index.html

const escapeHtml = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

let history = [];   // plain {role, content} turns, the context sent with each question
let running = null; // AbortController of the question in progress

// ---- Rendering ----
// Small, safe Markdown subset: escape everything, then **bold**, `code`, lists and paragraphs.
function renderMarkdown(text) {
  const inline = (s) => escapeHtml(s)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  const out = [];
  let list = null;
  for (const line of text.split('\n')) {
    const bullet = line.match(/^\s*[-*•]\s+(.*)$/);
    const numbered = line.match(/^\s*\d+[.)]\s+(.*)$/);
    const item = bullet || numbered;
    const kind = bullet ? 'ul' : 'ol';
    if (item) {
      if (list !== kind) { if (list) out.push(`</${list}>`); out.push(`<${kind}>`); list = kind; }
      out.push(`<li>${inline(item[1])}</li>`);
      continue;
    }
    if (list) { out.push(`</${list}>`); list = null; }
    if (line.trim()) out.push(`<p>${inline(line.replace(/^#+\s*/, ''))}</p>`);
  }
  if (list) out.push(`</${list}>`);
  return out.join('');
}

function addBubble(role, html = '') {
  const el = document.createElement('div');
  el.className = `msg ${role}`;
  el.innerHTML = html;
  $('chatLog').append(el);
  el.scrollIntoView({ block: 'end' });
  return el;
}

function addActivity(text, status) {
  const el = document.createElement('div');
  el.className = `activity${status ? ` ${status}` : ''}`;
  el.textContent = text;
  $('chatLog').append(el);
  el.scrollIntoView({ block: 'end' });
  return el;
}

function setBusy(busy) {
  $('chatSend').hidden = busy;
  $('chatStop').hidden = !busy;
  $('chatInput').disabled = busy;
  if (!busy) $('chatInput').focus();
}

// Tool activity: an unfinished chip is replaced once its result arrives.
const activityChips = new Map();
function showActivity({ label, status }) {
  const existing = activityChips.get(label);
  if (existing) {
    existing.className = `activity ${status}`;
    return;
  }
  activityChips.set(label, addActivity(label, status));
}

// Map actions requested by the assistant's tools.
function applyAction(action) {
  if (action.type === 'journey') app.showJourney(action.from, action.to, action.date);
  else if (action.type === 'reach') app.showReach(action.from, action.hours);
}

// ---- Streaming ----
// Reads the text/event-stream body and calls `on(event, data)` for each message.
async function readEvents(response, on) {
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const chunks = buffer.split('\n\n');
    buffer = chunks.pop();
    for (const chunk of chunks) {
      let event = 'message', data = '';
      for (const line of chunk.split('\n')) {
        if (line.startsWith('event:')) event = line.slice(6).trim();
        else if (line.startsWith('data:')) data += line.slice(5).trim();
      }
      if (!data) continue;
      try { on(event, JSON.parse(data)); } catch { /* ignore malformed frames */ }
    }
  }
}

async function send(text) {
  if (running || !text.trim()) return;
  $('chatSuggestions').hidden = true;
  addBubble('user', renderMarkdown(text));
  const turn = { role: 'user', content: text };
  running = new AbortController();
  activityChips.clear();
  setBusy(true);

  const bubble = addBubble('assistant', `<span class="typing">${t('chat.thinking')}</span>`);
  let answer = '';
  let failed = false;

  try {
    const res = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: [...history, turn], lang: getLang() }),
      signal: running.signal,
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      throw new Error(body.error || `the assistant is unavailable (${res.status})`);
    }
    await readEvents(res, (event, data) => {
      if (event === 'delta') {
        answer += data.text;
        bubble.innerHTML = renderMarkdown(answer);
        bubble.scrollIntoView({ block: 'end' });
      } else if (event === 'activity') {
        showActivity(data);
      } else if (event === 'action') {
        applyAction(data);
      } else if (event === 'error') {
        failed = true;
        addActivity(data.message, 'failed');
      }
    });
    if (answer.trim()) {
      bubble.innerHTML = renderMarkdown(answer);
      history = [...history, turn, { role: 'assistant', content: answer }];
    } else {
      bubble.remove();
      if (!failed) addActivity(t('chat.failed'), 'failed');
    }
  } catch (e) {
    bubble.remove();
    addActivity(
      e.name === 'AbortError'
        ? t('chat.stopped')
        : `${t('chat.error')} ${e.message}`,
      'failed',
    );
  } finally {
    running = null;
    setBusy(false);
  }
}

function clearChat() {
  running?.abort();
  history = [];
  activityChips.clear();
  $('chatLog').innerHTML = '';
  $('chatSuggestions').hidden = false;
  $('chatInput').focus();
}

// ---- Wiring ----
function openChat() {
  $('chat').hidden = false;
  $('chatOpen').hidden = true;
  $('chatInput').focus();
}

$('chatOpen').addEventListener('click', openChat);
$('chatClose').addEventListener('click', () => {
  $('chat').hidden = true;
  $('chatOpen').hidden = false;
});
$('chatClear').addEventListener('click', clearChat);
$('chatForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const text = $('chatInput').value;
  $('chatInput').value = '';
  send(text);
});
$('chatInput').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('chatForm').requestSubmit(); }
});
$('chatStop').addEventListener('click', () => running?.abort());
$('chatSuggestions').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (b) send(b.textContent);
});

// ?chat=1 opens the assistant straight away, and ?ask=… also asks that question,
// so a link can point someone at a ready answer.
const params = new URLSearchParams(location.search);
const asked = params.get('ask');
if (params.get('chat') === '1' || asked) openChat();
if (asked) send(asked);
