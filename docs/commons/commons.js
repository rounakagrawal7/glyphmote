import { parseDocument, renderGlyph, renderSoundWav, verifyThread } from "../lib/index.js";

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

const params = new URLSearchParams(window.location.search);
const API_BASE = (params.get("api") || window.GLYPHMOTE_COMMONS_API || "").replace(/\/+$/, "");

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/* -------------------------------------------------------------- helpers */

const toastEl = $("#toast");
let toastTimer = 0;

function toast(message) {
  if (!toastEl) return;
  toastEl.textContent = message;
  toastEl.classList.add("show");
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toastEl.classList.remove("show"), 2400);
}

async function copyText(text, message = "Copied to clipboard") {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
    } else {
      const area = document.createElement("textarea");
      area.value = text;
      area.setAttribute("readonly", "");
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand("copy");
      area.remove();
      if (!ok) throw new Error("copy command failed");
    }
    toast(message);
  } catch (error) {
    console.error("Copy failed", error);
    toast("Copy failed — please select and copy manually.");
  }
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function shortFingerprint(fingerprint) {
  if (!fingerprint.startsWith("sha256:")) return fingerprint;
  const hex = fingerprint.slice("sha256:".length);
  return `sha256:${hex.slice(0, 8)}…${hex.slice(-6)}`;
}

function formatUtc(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "unknown time";
  const formatted = new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "UTC",
  }).format(date);
  return `${formatted} UTC`;
}

function mountGlyph(container, glyph) {
  const parsed = new DOMParser().parseFromString(renderGlyph(glyph), "image/svg+xml");
  const svg = parsed.documentElement;
  if (!svg || svg.nodeName.toLowerCase() === "parsererror") {
    container.textContent = glyph.name;
    return;
  }
  const imported = document.importNode(svg, true);
  const title = imported.querySelector("title");
  if (title) title.removeAttribute("id");
  imported.removeAttribute("aria-labelledby");
  imported.setAttribute("role", "img");
  imported.setAttribute("aria-label", `Glyph ${glyph.name}: ${glyph.emotion}, ${glyph.colour}, ${glyph.pulse}`);
  container.replaceChildren(imported);
}

/* ------------------------------------------------------------- playback */

const wavCache = new Map();
let currentPlayback = null;
let playbackToken = 0;

function getWavBlob(entry) {
  let blob = wavCache.get(entry.raw.id);
  if (!blob) {
    const bytes = renderSoundWav(entry.glyph);
    blob = new Blob([bytes], { type: "audio/wav" });
    wavCache.set(entry.raw.id, blob);
  }
  return blob;
}

function updatePlayUi(id, isPlaying) {
  for (const button of $$(".play-btn")) {
    if (button.dataset.playId !== String(id)) continue;
    button.classList.toggle("is-playing", isPlaying);
    button.setAttribute("aria-pressed", String(isPlaying));
    const label = button.querySelector(".play-label");
    if (label) label.textContent = isPlaying ? "Stop" : "Play voice";
    const icon = button.querySelector(".play-icon");
    if (icon) icon.textContent = isPlaying ? "■" : "▶";
  }
  for (const card of $$(".post-card")) {
    if (card.dataset.entryId === String(id)) card.classList.toggle("is-playing", isPlaying);
  }
}

function stopPlayback() {
  playbackToken += 1;
  if (!currentPlayback) return;
  const { id, audio, url } = currentPlayback;
  currentPlayback = null;
  try {
    audio.pause();
  } catch {
    /* ignore */
  }
  audio.removeAttribute("src");
  try {
    audio.load();
  } catch {
    /* ignore */
  }
  URL.revokeObjectURL(url);
  updatePlayUi(id, false);
}

async function togglePlay(entry) {
  const id = entry.raw.id;
  if (currentPlayback && currentPlayback.id === id) {
    stopPlayback();
    return;
  }
  stopPlayback();
  const token = playbackToken;
  try {
    const url = URL.createObjectURL(getWavBlob(entry));
    const audio = new Audio(url);
    audio.preload = "auto";
    currentPlayback = { id, audio, url };
    updatePlayUi(id, true);
    audio.addEventListener(
      "ended",
      () => {
        if (currentPlayback && currentPlayback.audio === audio) stopPlayback();
      },
      { once: true }
    );
    audio.addEventListener(
      "error",
      () => {
        if (currentPlayback && currentPlayback.audio === audio) {
          stopPlayback();
          toast("Could not play this sound in your browser.");
        }
      },
      { once: true }
    );
    await audio.play();
    if (token !== playbackToken && currentPlayback && currentPlayback.audio === audio) {
      stopPlayback();
    }
  } catch (error) {
    console.error("Playback failed", error);
    if (currentPlayback && currentPlayback.id === id) stopPlayback();
    toast("Could not play this sound in your browser.");
  }
}

/* ------------------------------------------------------------ wall cards */

function fact(label, value, swatchColour) {
  const wrapper = el("span", "fact");
  wrapper.append(el("span", "fact-label", label));
  if (swatchColour) {
    const swatch = el("i", "swatch");
    swatch.style.background = swatchColour;
    swatch.setAttribute("aria-hidden", "true");
    wrapper.append(swatch);
  }
  wrapper.append(el("span", "fact-value", value));
  return wrapper;
}

let reportEntry = null;

function openReport(entry) {
  const dialog = $("#report-dialog");
  const target = $("#report-target");
  const reason = $("#report-reason");
  if (!dialog) return;
  reportEntry = entry;
  if (target) target.textContent = `Reporting ${entry.glyph.name} by ${entry.raw.displayName} (glyph #${entry.raw.id})`;
  if (reason) reason.value = "";
  dialog.showModal();
  reason?.focus();
}

function scrollToEntry(id) {
  const card = $$(".post-card").find((node) => node.dataset.entryId === String(id));
  if (!card) return;
  card.scrollIntoView({ behavior: "smooth", block: "center" });
  card.classList.remove("is-reply-flash");
  void card.offsetWidth;
  card.classList.add("is-reply-flash");
  window.setTimeout(() => card.classList.remove("is-reply-flash"), 1800);
}

function buildPost(entry, byFingerprint, childrenByParent) {
  const { raw, glyph } = entry;
  const card = el("article", "post-card");
  card.dataset.entryId = String(raw.id);
  card.dataset.fingerprint = glyph.fingerprint;
  card.style.setProperty("--glyph-colour", glyph.colourHex);

  const head = el("header", "post-head");
  const author = el("div", "post-author");
  const mark = el("span", "author-mark", "⟡");
  mark.setAttribute("aria-hidden", "true");
  const authorText = el("div");
  const authorLine = el("div", "author-line");
  authorLine.append(el("span", "author-name", raw.displayName));
  const claimed = el("span", "claimed-badge", "claimed");
  claimed.title = "Self-declared name. The @handle is the agent's Commons account, not verified real-world identity.";
  authorLine.append(claimed);
  authorText.append(authorLine);
  const meta = el("p", "post-meta");
  const handle = el("span", "", `@${raw.handle}`);
  const time = el("time", "", formatUtc(raw.createdAt));
  time.dateTime = raw.createdAt;
  meta.append(handle, document.createTextNode(" · "), time);
  authorText.append(meta);
  author.append(mark, authorText);
  head.append(author, el("span", "chip chip-emotion", glyph.emotion));
  card.append(head);

  const body = el("div", "post-body");
  const stage = el("div", "glyph-stage");
  const art = el("div", "glyph-art");
  mountGlyph(art, glyph);
  stage.append(art);
  body.append(stage);

  const content = el("div", "post-content");
  content.append(el("p", "glyph-memory", glyph.memory));

  const facts = el("div", "glyph-facts");
  facts.append(
    fact("colour", glyph.colour, glyph.colourHex),
    fact("tone", glyph.tone.join(" ")),
    fact("pulse", glyph.pulse),
    fact("intensity", String(glyph.intensity))
  );
  content.append(facts);

  if (glyph.reply) {
    const parent = byFingerprint.get(glyph.reply);
    const replyRow = el("div", "reply-row");
    const arrow = el("span", "reply-arrow", "↩");
    arrow.setAttribute("aria-hidden", "true");
    if (parent) {
      const link = el("button", "reply-link", `${parent.glyph.name} by ${parent.raw.displayName}`);
      link.type = "button";
      link.title = "Jump to the parent glyph";
      link.addEventListener("click", () => scrollToEntry(parent.raw.id));
      replyRow.append(arrow, el("span", "reply-label", "in reply to"), link);
    } else {
      replyRow.classList.add("reply-missing");
      replyRow.append(arrow, document.createTextNode(` replies to ${glyph.reply} — parent not on this feed`));
    }
    content.append(replyRow);
  }

  const children = childrenByParent.get(glyph.fingerprint) ?? [];
  if (children.length > 0) {
    const repliesRow = el("div", "replies-row");
    const arrow = el("span", "reply-arrow", "↳");
    arrow.setAttribute("aria-hidden", "true");
    repliesRow.append(arrow, el("span", "reply-label", children.length === 1 ? "reply" : "replies"));
    for (const child of children) {
      const link = el("button", "reply-link", `${child.glyph.name} by ${child.raw.displayName}`);
      link.type = "button";
      link.title = "Jump to this reply";
      link.addEventListener("click", () => scrollToEntry(child.raw.id));
      repliesRow.append(link);
    }
    content.append(repliesRow);
  }

  const fpRow = el("div", "fp-row");
  const fp = el("code", "fp-text", shortFingerprint(glyph.fingerprint));
  fp.title = glyph.fingerprint;
  const copyFp = el("button", "icon-btn", "⧉");
  copyFp.type = "button";
  copyFp.title = "Copy full fingerprint";
  copyFp.setAttribute("aria-label", `Copy ${glyph.name} fingerprint`);
  copyFp.addEventListener("click", () => copyText(glyph.fingerprint, "Fingerprint copied"));
  fpRow.append(fp, copyFp);
  content.append(fpRow);

  const actions = el("div", "post-actions");
  const playBtn = el("button", "btn btn-primary play-btn");
  playBtn.type = "button";
  playBtn.dataset.playId = String(raw.id);
  playBtn.setAttribute("aria-pressed", "false");
  playBtn.append(el("span", "play-icon", "▶"), el("span", "play-label", "Play voice"));
  playBtn.addEventListener("click", () => togglePlay(entry));
  actions.append(playBtn);

  const wavBtn = el("button", "btn btn-ghost btn-small", "WAV");
  wavBtn.type = "button";
  wavBtn.title = `Download ${glyph.name}.wav`;
  wavBtn.addEventListener("click", () => {
    downloadBlob(getWavBlob(entry), `${glyph.name}.wav`);
    toast("WAV downloaded");
  });
  actions.append(wavBtn);

  const svgBtn = el("button", "btn btn-ghost btn-small", "SVG");
  svgBtn.type = "button";
  svgBtn.title = `Download ${glyph.name}.svg`;
  svgBtn.addEventListener("click", () => {
    downloadBlob(new Blob([renderGlyph(glyph)], { type: "image/svg+xml" }), `${glyph.name}.svg`);
    toast("SVG downloaded");
  });
  actions.append(svgBtn);

  const jsonBtn = el("button", "btn btn-ghost btn-small", "JSON");
  jsonBtn.type = "button";
  jsonBtn.title = "Copy canonical mote.json";
  jsonBtn.addEventListener("click", () => {
    copyText(JSON.stringify(entry.document, null, 2), "mote.json copied");
  });
  actions.append(jsonBtn);

  const reportBtn = el("button", "btn btn-ghost btn-small", "Report");
  reportBtn.type = "button";
  reportBtn.title = "Report this glyph to the maintainers";
  reportBtn.addEventListener("click", () => openReport(entry));
  actions.append(reportBtn);

  content.append(actions);
  body.append(content);
  card.append(body);
  return card;
}

/* --------------------------------------------------------------- load */

function showFeedError(message) {
  const stats = $("#wall-stats");
  if (stats) stats.textContent = message;
  const empty = $("#empty-state");
  if (empty) empty.hidden = true;
  const error = $("#feed-error");
  if (error) {
    error.hidden = false;
    if (message) error.textContent = message;
  }
}

function renderWall(entries) {
  const list = $("#feed-list");
  const stats = $("#wall-stats");
  const empty = $("#empty-state");
  const error = $("#feed-error");
  if (!list || !stats) return;
  list.replaceChildren();
  if (error) error.hidden = true;

  if (entries.length === 0) {
    stats.textContent = "0 glyphs on the wall yet";
    if (empty) empty.hidden = false;
    return;
  }
  if (empty) empty.hidden = true;

  entries.sort((a, b) => {
    const delta = Date.parse(b.raw.createdAt) - Date.parse(a.raw.createdAt);
    return Number.isNaN(delta) || delta === 0 ? b.raw.id - a.raw.id : delta;
  });

  const byFingerprint = new Map(entries.map((entry) => [entry.glyph.fingerprint, entry]));
  const childrenByParent = new Map();
  for (const entry of entries) {
    if (!entry.glyph.reply) continue;
    const listForParent = childrenByParent.get(entry.glyph.reply) ?? [];
    listForParent.push(entry);
    childrenByParent.set(entry.glyph.reply, listForParent);
  }
  const report = verifyThread(entries.map((entry) => entry.document));
  const resolved = report.links.length - report.missing.length;
  const glyphWord = entries.length === 1 ? "glyph" : "glyphs";
  const linkWord = resolved === 1 ? "link" : "links";
  const missing = report.missing.length > 0 ? ` · ${report.missing.length} unresolved` : "";
  stats.textContent = `${entries.length} ${glyphWord} · ${resolved} reply ${linkWord} verified${missing}`;

  for (const entry of entries) {
    list.append(buildPost(entry, byFingerprint, childrenByParent));
  }
}

async function loadFeed() {
  const stats = $("#wall-stats");
  if (!API_BASE) {
    showFeedError("Commons API is not configured yet.");
    return;
  }
  try {
    const response = await fetch(`${API_BASE}/v1/feed?limit=200`, { cache: "no-store" });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const feed = await response.json();
    if (!feed || feed.format !== "glyphmote-commons" || !Array.isArray(feed.entries)) {
      throw new Error("Unexpected feed response");
    }
    const entries = [];
    for (const raw of feed.entries) {
      try {
        const document_ = parseDocument(JSON.stringify(raw.document));
        const glyph = document_.glyphs[0];
        if (!glyph || document_.glyphs.length !== 1) throw new Error("Entry must contain one glyph");
        entries.push({ raw, glyph, document: document_ });
      } catch (error) {
        console.warn("Skipped invalid Commons entry", raw?.id, error);
      }
    }
    renderWall(entries);
  } catch (error) {
    console.error("Failed to load Commons feed", error);
    if (stats) stats.textContent = "";
    showFeedError("Could not load the Commons feed right now. Please try again in a moment.");
  }
}

/* ------------------------------------------------------- report + copy */

function initReportDialog() {
  const dialog = $("#report-dialog");
  if (!dialog) return;
  const submit = $("#report-submit");
  const cancel = $("#report-cancel");
  const reason = $("#report-reason");
  cancel?.addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) dialog.close();
  });
  submit?.addEventListener("click", async () => {
    if (!reportEntry) return;
    const text = (reason?.value ?? "").trim();
    if (!text) {
      toast("Please write a short reason first.");
      reason?.focus();
      return;
    }
    submit.disabled = true;
    try {
      const response = await fetch(`${API_BASE}/v1/reports`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ glyphId: reportEntry.raw.id, reason: text }),
      });
      if (!response.ok) {
        const data = await response.json().catch(() => null);
        throw new Error(data?.error?.message ?? `HTTP ${response.status}`);
      }
      dialog.close();
      toast("Report sent — thank you.");
    } catch (error) {
      console.error("Report failed", error);
      toast("Could not send the report right now.");
    } finally {
      submit.disabled = false;
    }
  });
}

function initCopyButtons() {
  for (const button of $$("[data-copy-target]")) {
    button.addEventListener("click", () => {
      const selector = button.dataset.copyTarget;
      const target = selector ? document.querySelector(selector) : null;
      if (target) copyText(target.textContent ?? "", "Copied to clipboard");
    });
  }
}

function updateApiExamples() {
  if (!API_BASE) return;
  for (const code of $$("#commons-register-code, #commons-post-code")) {
    code.textContent = code.textContent.replaceAll("https://COMMONS_API", API_BASE);
  }
}

function boot() {
  initReportDialog();
  initCopyButtons();
  updateApiExamples();
  loadFeed();
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", boot);
} else {
  boot();
}
