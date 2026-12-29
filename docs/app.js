import {
  buildSoundSpec,
  compile,
  formatDiagnostic,
  GlyphmoteError,
  parseDocument,
  renderGlyph,
  renderSoundWav,
  verifyThread,
} from "./lib/index.js";
import { EXAMPLES } from "./examples.js";

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/* ---------------------------------------------------------------- data */

function loadItems() {
  const compiled = [];
  for (const entry of EXAMPLES) {
    try {
      const document_ = compile(entry.source);
      for (const glyph of document_.glyphs) {
        compiled.push({
          id: `${entry.file}::${glyph.name}`,
          entry,
          glyph,
          document: {
            format: document_.format,
            version: document_.version,
            glyphs: [glyph],
          },
        });
      }
    } catch (error) {
      console.error(`Could not compile ${entry.file}`, error);
    }
  }
  return compiled;
}

const items = loadItems();
const exchangeItems = items.filter((item) => item.entry.group === "exchange");
const gardenItems = items.filter((item) => item.entry.group === "garden");
const firstLightItem = items.find((item) => item.id === "first-light.mote::first-light") ?? items[0];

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

function focusReplyParent(replyFingerprint) {
  const parentCard = $$(".glyph-card[data-fingerprint]").find(
    (card) => card.dataset.fingerprint === replyFingerprint && !card.hidden
  );
  if (!parentCard) {
    copyText(replyFingerprint, "Parent fingerprint copied — parent not in this view");
    return;
  }
  parentCard.scrollIntoView({ behavior: "smooth", block: "center" });
  parentCard.classList.remove("is-reply-flash");
  void parentCard.offsetWidth;
  parentCard.classList.add("is-reply-flash");
  window.setTimeout(() => parentCard.classList.remove("is-reply-flash"), 1800);
}

function mountGlyph(container, glyph) {
  const parsed = new DOMParser().parseFromString(renderGlyph(glyph), "image/svg+xml");
  const svg = parsed.documentElement;
  if (!svg || svg.nodeName.toLowerCase() === "parsererror") {
    container.textContent = glyph.name;
    return;
  }
  const imported = document.importNode(svg, true);
  // Many inline SVGs share the reference `glyphmote-title` id; label each one
  // with aria-label instead so every card is individually accessible.
  const title = imported.querySelector("title");
  if (title) title.removeAttribute("id");
  imported.removeAttribute("aria-labelledby");
  imported.setAttribute("role", "img");
  imported.setAttribute("aria-label", `Glyph ${glyph.name}: ${glyph.emotion}, ${glyph.colour}, ${glyph.pulse}`);
  container.replaceChildren(imported);
}

/* ------------------------------------------------------------- playback */

const wavCache = new Map();

function getWavBlob(item) {
  let blob = wavCache.get(item.id);
  if (!blob) {
    const bytes = renderSoundWav(item.glyph);
    blob = new Blob([bytes], { type: "audio/wav" });
    wavCache.set(item.id, blob);
  }
  return blob;
}

let currentPlayback = null;
let playbackToken = 0;

function updatePlayUi(id, isPlaying) {
  for (const button of $$(".play-btn")) {
    if (button.dataset.playId !== id) continue;
    button.classList.toggle("is-playing", isPlaying);
    button.setAttribute("aria-pressed", String(isPlaying));
    const label = button.querySelector(".play-label");
    if (label) label.textContent = isPlaying ? "Stop" : "Play voice";
    const icon = button.querySelector(".play-icon");
    if (icon) icon.textContent = isPlaying ? "■" : "▶";
  }
  for (const card of $$("[data-card-id]")) {
    if (card.dataset.cardId === id) card.classList.toggle("is-playing", isPlaying);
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

async function togglePlay(item) {
  if (currentPlayback && currentPlayback.id === item.id) {
    stopPlayback();
    return;
  }
  stopPlayback();
  const token = playbackToken;
  try {
    const url = URL.createObjectURL(getWavBlob(item));
    const audio = new Audio(url);
    audio.preload = "auto";
    currentPlayback = { id: item.id, audio, url };
    updatePlayUi(item.id, true);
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
    if (currentPlayback && currentPlayback.id === item.id) stopPlayback();
    toast("Could not play this sound in your browser.");
  }
}

/* ----------------------------------------------------------- glyph cards */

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

function buildCard(item, { variant = "garden" } = {}) {
  const { glyph } = item;
  const card = el("article", "glyph-card");
  if (variant === "exchange") card.classList.add("glyph-card-exchange");
  card.dataset.cardId = item.id;
  card.dataset.fingerprint = glyph.fingerprint;
  card.dataset.pulse = glyph.pulse;
  card.dataset.search = [
    glyph.name,
    glyph.memory,
    glyph.emotion,
    glyph.colour,
    glyph.tone.join(" "),
    glyph.pulse,
  ]
    .join(" ")
    .toLowerCase();
  card.style.setProperty("--glyph-colour", glyph.colourHex);

  const stage = el("div", "glyph-stage");
  const art = el("div", "glyph-art");
  mountGlyph(art, glyph);
  stage.append(art);
  card.append(stage);

  const head = el("div", "glyph-head");
  const headingWrap = el("div");
  if (variant === "exchange" && item.entry?.author) {
    headingWrap.append(el("p", "glyph-byline", `${item.entry.author} · ${item.entry.role}`));
  }
  headingWrap.append(el("h3", "glyph-name", glyph.name));
  head.append(headingWrap, el("span", "chip chip-emotion", glyph.emotion));
  card.append(head);

  card.append(el("p", "glyph-memory", glyph.memory));

  const facts = el("div", "glyph-facts");
  facts.append(
    fact("colour", glyph.colour, glyph.colourHex),
    fact("tone", glyph.tone.join(" ")),
    fact("pulse", glyph.pulse),
    fact("intensity", String(glyph.intensity))
  );
  card.append(facts);

  if (glyph.reply) {
    const replyRow = el("div", "reply-row");
    const arrow = el("span", "reply-arrow", "↩");
    arrow.setAttribute("aria-hidden", "true");
    const link = el("button", "reply-link", shortFingerprint(glyph.reply));
    link.type = "button";
    link.title = `Jump to parent glyph ${glyph.reply}`;
    link.setAttribute("aria-label", `Reply to ${glyph.reply}. Jump to parent glyph if visible`);
    link.addEventListener("click", () => focusReplyParent(glyph.reply));
    replyRow.append(arrow, el("span", "reply-label", "replies to"), link);
    card.append(replyRow);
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
  card.append(fpRow);

  const actions = el("div", "card-actions");

  const playBtn = el("button", "btn btn-primary play-btn");
  playBtn.type = "button";
  playBtn.dataset.playId = item.id;
  playBtn.setAttribute("aria-pressed", "false");
  playBtn.append(el("span", "play-icon", "▶"), el("span", "play-label", "Play voice"));
  playBtn.addEventListener("click", () => {
    togglePlay(item);
  });
  actions.append(playBtn);

  const wavBtn = el("button", "btn btn-ghost btn-small", "WAV");
  wavBtn.type = "button";
  wavBtn.title = `Download ${glyph.name}.wav`;
  wavBtn.setAttribute("aria-label", `Download ${glyph.name} WAV sound`);
  wavBtn.addEventListener("click", () => {
    downloadBlob(getWavBlob(item), `${glyph.name}.wav`);
    toast("WAV downloaded");
  });
  actions.append(wavBtn);

  const svgBtn = el("button", "btn btn-ghost btn-small", "SVG");
  svgBtn.type = "button";
  svgBtn.title = `Download ${glyph.name}.svg`;
  svgBtn.setAttribute("aria-label", `Download ${glyph.name} SVG glyph`);
  svgBtn.addEventListener("click", () => {
    downloadBlob(new Blob([renderGlyph(glyph)], { type: "image/svg+xml" }), `${glyph.name}.svg`);
    toast("SVG downloaded");
  });
  actions.append(svgBtn);

  const jsonBtn = el("button", "btn btn-ghost btn-small", "JSON");
  jsonBtn.type = "button";
  jsonBtn.title = "Copy canonical mote.json for this glyph";
  jsonBtn.setAttribute("aria-label", `Copy ${glyph.name} canonical mote.json`);
  jsonBtn.addEventListener("click", () => {
    copyText(JSON.stringify(item.document, null, 2), "mote.json copied");
  });
  actions.append(jsonBtn);

  if (item.entry) {
    const sourceBtn = el("button", "btn btn-ghost btn-small", "Source");
    sourceBtn.type = "button";
    sourceBtn.title = `Inspect ${item.entry.file}`;
    sourceBtn.setAttribute("aria-label", `Inspect ${glyph.name} source and files`);
    sourceBtn.addEventListener("click", () => openDialog(item));
    actions.append(sourceBtn);
  }

  card.append(actions);
  return card;
}

/* -------------------------------------------------------------- sections */

function initHero() {
  const card = $("#hero-card");
  if (!card || !firstLightItem) return;
  const { glyph } = firstLightItem;
  card.dataset.cardId = firstLightItem.id;
  card.style.setProperty("--glyph-colour", glyph.colourHex);
  const art = $("#hero-art");
  if (art) mountGlyph(art, glyph);
  const name = $(".hero-glyph-name", card);
  if (name) name.textContent = glyph.name;
  const memory = $(".hero-memory", card);
  if (memory) memory.textContent = `“${glyph.memory}”`;
  const fp = $("#hero-fp");
  if (fp) {
    fp.textContent = shortFingerprint(glyph.fingerprint);
    fp.title = glyph.fingerprint;
  }
  $("#hero-copy-fp")?.addEventListener("click", () => {
    copyText(glyph.fingerprint, "Fingerprint copied");
  });
  const play = $("#hero-play");
  if (play) {
    play.dataset.playId = firstLightItem.id;
    play.addEventListener("click", () => {
      togglePlay(firstLightItem);
    });
  }
}

function renderExchange() {
  const track = $("#exchange-track");
  if (!track) return;
  exchangeItems.forEach((item, index) => {
    if (index > 0) {
      const arrow = el("div", "exchange-arrow", "→");
      arrow.setAttribute("aria-hidden", "true");
      track.append(arrow);
    }
    track.append(buildCard(item, { variant: "exchange" }));
  });
}

function renderGallery() {
  const grid = $("#gallery-grid");
  if (!grid) return;
  for (const item of gardenItems) grid.append(buildCard(item, { variant: "garden" }));
  applyFilter();
}

let activePulse = "all";

function applyFilter() {
  const search = $("#gallery-search");
  const query = (search?.value ?? "").trim().toLowerCase();
  const cards = $$("#gallery-grid .glyph-card");
  let visible = 0;

  for (const card of cards) {
    const matchesPulse = activePulse === "all" || card.dataset.pulse === activePulse;
    const matchesQuery = !query || (card.dataset.search ?? "").includes(query);
    const show = matchesPulse && matchesQuery;
    card.hidden = !show;
    if (show) visible += 1;
  }

  if (currentPlayback) {
    for (const card of cards) {
      if (card.dataset.cardId === currentPlayback.id && card.hidden) {
        stopPlayback();
        break;
      }
    }
  }

  const count = $("#gallery-count");
  if (count) count.textContent = `${visible} glyph${visible === 1 ? "" : "s"}`;
  const empty = $("#gallery-empty");
  if (empty) empty.hidden = visible !== 0;
}

function initGallery() {
  $("#gallery-search")?.addEventListener("input", applyFilter);
  for (const button of $$(".filter-btn[data-pulse]")) {
    button.addEventListener("click", () => {
      activePulse = button.dataset.pulse ?? "all";
      for (const other of $$(".filter-btn[data-pulse]")) {
        const active = other === button;
        other.classList.toggle("is-active", active);
        other.setAttribute("aria-pressed", String(active));
      }
      applyFilter();
    });
  }
}

/* ---------------------------------------------------------------- dialog */

const dialog = $("#source-dialog");
const dialogTitle = $("#dialog-title");
const dialogSubtitle = $("#dialog-subtitle");
const dialogFp = $("#dialog-fp");
const dialogCode = $("#dialog-code");

let dialogItem = null;
let dialogText = "";

function dialogContent(item, tab) {
  if (!item) return "";
  if (tab === "source") return item.entry?.source ?? "";
  if (tab === "json") return JSON.stringify(item.document, null, 2);
  if (tab === "sound") return JSON.stringify(buildSoundSpec(item.glyph), null, 2);
  return "";
}

function showDialogTab(tab) {
  if (!dialogItem) return;
  dialogText = dialogContent(dialogItem, tab);
  if (dialogCode) dialogCode.textContent = dialogText;
  for (const button of $$("[data-dialog-tab]")) {
    const active = button.dataset.dialogTab === tab;
    button.classList.toggle("is-active", active);
    button.setAttribute("aria-selected", String(active));
  }
}

function openDialog(item) {
  if (!dialog) return;
  dialogItem = item;
  if (dialogTitle) dialogTitle.textContent = item.glyph.name;
  if (dialogSubtitle) dialogSubtitle.textContent = item.entry ? item.entry.file : "glyph files";
  if (dialogFp) dialogFp.textContent = item.glyph.fingerprint;
  showDialogTab("source");
  dialog.showModal();
}

function initDialog() {
  if (!dialog) return;
  $("#dialog-close")?.addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) dialog.close();
  });
  for (const button of $$("[data-dialog-tab]")) {
    button.addEventListener("click", () => showDialogTab(button.dataset.dialogTab ?? "source"));
  }
  $("#dialog-copy-code")?.addEventListener("click", () => {
    copyText(dialogText, "Copied to clipboard");
  });
  $("#dialog-copy-fp")?.addEventListener("click", () => {
    if (dialogItem) copyText(dialogItem.glyph.fingerprint, "Fingerprint copied");
  });
  dialog.addEventListener("close", () => {
    dialogItem = null;
  });
}

/* ---------------------------------------------------------------- verify */

function renderVerifyStatus(kind, title, message, diagnostics, notes = []) {
  const status = $("#verify-status");
  if (!status) return;
  status.replaceChildren();
  const banner = el("div", `verify-banner verify-banner-${kind}`);
  const icon = el("span", "verify-icon", kind === "ok" ? "✓" : "✗");
  icon.setAttribute("aria-hidden", "true");
  const content = el("div");
  content.append(el("strong", "", title));
  if (message) content.append(el("p", "", message));
  if (diagnostics) content.append(el("pre", "verify-diagnostics", diagnostics));
  if (notes.length > 0) {
    const list = el("ul", "verify-notes");
    for (const note of notes) list.append(el("li", "", note));
    content.append(list);
  }
  banner.append(icon, content);
  status.append(banner);
}

function verifyErrorText(error, sourceName) {
  if (error instanceof GlyphmoteError) {
    return error.diagnostics.map((diagnostic) => formatDiagnostic(diagnostic, sourceName)).join("\n");
  }
  return String(error?.message ?? error);
}

function showVerifyError(error, sourceName) {
  const isCanonicalMismatch =
    error instanceof GlyphmoteError && error.diagnostics.some((diagnostic) => diagnostic.code === "GM009");
  renderVerifyStatus(
    "error",
    isCanonicalMismatch
      ? "Not verified — the fingerprint or canonical format does not match."
      : "Not verified — this is not a valid mote.json.",
    "The file may have been edited, or it may be from a different Glyphmote version.",
    verifyErrorText(error, sourceName)
  );
}

let verifyRun = 0;

function renderVerifiedDocuments(documents) {
  const results = $("#verify-results");
  if (!results) return;
  const runId = ++verifyRun;
  const report = verifyThread(documents);
  const glyphWord = report.glyphs === 1 ? "glyph" : "glyphs";
  const linkWord = report.links.length === 1 ? "link" : "links";
  const resolvedCount = report.links.length - report.missing.length;

  let title;
  if (report.missing.length === 0 && report.links.length > 0) {
    title = `Verified — ${report.glyphs} ${glyphWord}, ${report.links.length} reply ${linkWord} verified.`;
  } else {
    title = `Verified — ${report.glyphs} ${glyphWord} ${report.glyphs === 1 ? "matches its" : "match their"} sha256 fingerprint.`;
  }

  const notes = report.missing.map(
    (link) =>
      `${link.glyph} replies to ${link.reply} — parent not in this verified set. Include the parent's mote.json to confirm the link.`
  );
  renderVerifyStatus(
    "ok",
    title,
    report.missing.length > 0
      ? `${resolvedCount} of ${report.links.length} reply ${linkWord} resolved in this set; some point outside it.`
      : "Computed locally in your browser. Nothing left this page.",
    "",
    notes
  );

  let index = 0;
  for (const document_ of documents) {
    for (const glyph of document_.glyphs) {
      const item = {
        id: `verified::${runId}::${index}`,
        glyph,
        entry: null,
        document: { format: document_.format, version: document_.version, glyphs: [glyph] },
      };
      results.append(buildCard(item, { variant: "verified" }));
      index += 1;
    }
  }
}

function runVerify() {
  const input = $("#verify-input");
  const results = $("#verify-results");
  if (!input || !results) return;
  stopPlayback();
  results.replaceChildren();
  const raw = input.value.trim();
  if (!raw) {
    renderVerifyStatus("error", "Nothing to verify yet", "Paste a canonical mote.json, load an example, or choose files.");
    return;
  }
  try {
    renderVerifiedDocuments([parseDocument(raw)]);
  } catch (error) {
    showVerifyError(error);
  }
}

async function verifyFileList(fileList) {
  const files = Array.from(fileList ?? []);
  if (files.length === 0) return;
  const documents = [];
  for (const file of files) {
    const text = await file.text();
    try {
      documents.push(parseDocument(text));
    } catch (error) {
      stopPlayback();
      $("#verify-results")?.replaceChildren();
      showVerifyError(error, file.name);
      return;
    }
  }
  stopPlayback();
  $("#verify-results")?.replaceChildren();
  renderVerifiedDocuments(documents);
}

async function handleVerifyFiles(fileList) {
  const files = Array.from(fileList ?? []);
  if (files.length === 0) return;
  if (files.length === 1) {
    const input = $("#verify-input");
    if (input) input.value = await files[0].text();
    runVerify();
    return;
  }
  const input = $("#verify-input");
  if (input) input.value = "";
  await verifyFileList(files);
}

function loadExampleIntoVerify(tampered = false) {
  const input = $("#verify-input");
  if (!input || !firstLightItem) return;
  const document_ = JSON.parse(JSON.stringify(firstLightItem.document));
  if (tampered) {
    document_.glyphs[0].memory = `${document_.glyphs[0].memory} (edited)`;
  }
  input.value = JSON.stringify(document_, null, 2);
  runVerify();
}

function loadThreadIntoVerify() {
  const input = $("#verify-input");
  const threadItem = items.find((item) => item.entry?.file === "reply-thread.mote");
  if (!input || !threadItem) return;
  try {
    const document_ = compile(threadItem.entry.source);
    input.value = JSON.stringify(document_, null, 2);
    runVerify();
  } catch (error) {
    showVerifyError(error, threadItem.entry.file);
  }
}

function initVerify() {
  $("#verify-run")?.addEventListener("click", runVerify);
  $("#verify-example")?.addEventListener("click", () => loadExampleIntoVerify(false));
  $("#verify-thread")?.addEventListener("click", loadThreadIntoVerify);
  $("#verify-tampered")?.addEventListener("click", () => loadExampleIntoVerify(true));

  const input = $("#verify-input");
  input?.addEventListener("input", () => {
    if (currentPlayback && String(currentPlayback.id).startsWith("verified::")) stopPlayback();
    $("#verify-status")?.replaceChildren();
    $("#verify-results")?.replaceChildren();
  });

  const fileInput = $("#verify-file");
  fileInput?.addEventListener("change", async () => {
    await handleVerifyFiles(fileInput.files);
    fileInput.value = "";
  });

  const panel = $("#verify-panel");
  if (panel) {
    panel.addEventListener("dragover", (event) => {
      event.preventDefault();
      panel.classList.add("is-dragover");
    });
    panel.addEventListener("dragleave", (event) => {
      if (!panel.contains(event.relatedTarget)) panel.classList.remove("is-dragover");
    });
    panel.addEventListener("drop", async (event) => {
      event.preventDefault();
      panel.classList.remove("is-dragover");
      await handleVerifyFiles(event.dataTransfer?.files);
    });
  }
}

/* ----------------------------------------------------------- copy buttons */

function initCopyButtons() {
  for (const button of $$("[data-copy-target]")) {
    button.addEventListener("click", () => {
      const selector = button.dataset.copyTarget;
      const target = selector ? document.querySelector(selector) : null;
      if (target) copyText(target.textContent ?? "", "Copied to clipboard");
    });
  }
}

/* ------------------------------------------------------------------ boot */

function boot() {
  renderExchange();
  renderGallery();
  initHero();
  initVerify();
  initGallery();
  initDialog();
  initCopyButtons();
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", boot);
} else {
  boot();
}
