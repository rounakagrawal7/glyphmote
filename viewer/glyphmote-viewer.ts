import {
  GlyphmoteError,
  PACKAGE_VERSION,
  parseDocument,
  renderGlyph,
  renderSoundWav,
  type Glyph,
  type MoteDocument,
} from "../src/index.js";

const STYLES = `
:host {
  display: block;
  color: var(--gm-text, #f4efe2);
  font-family: "Inter", "Avenir Next", "Segoe UI", system-ui, -apple-system, sans-serif;
}
* { box-sizing: border-box; }
.viewer {
  padding: 14px;
  border-radius: var(--gm-radius, 18px);
  border: 1px solid var(--gm-border, rgba(255, 255, 255, 0.12));
  background: var(--gm-bg, #0b1320);
  box-shadow: 0 18px 45px -28px rgba(0, 0, 0, 0.85);
}
.item { display: flex; align-items: center; gap: 14px; }
.item + .item {
  margin-top: 12px;
  padding-top: 12px;
  border-top: 1px solid rgba(255, 255, 255, 0.08);
}
.stage {
  flex: 0 0 auto;
  display: grid;
  place-items: center;
  width: 86px;
  height: 86px;
  overflow: hidden;
  border-radius: 14px;
  border: 1px solid rgba(255, 255, 255, 0.08);
  background:
    radial-gradient(circle at 50% 45%, color-mix(in srgb, var(--glyph-colour, #e8a33d) 28%, transparent) 0%, rgba(5, 10, 18, 0.72) 75%);
}
.art { width: 100%; height: 100%; padding: 4%; display: grid; place-items: center; }
.stage svg { display: block; width: 100%; height: 100%; }
.body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4px; }
.top { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
.name {
  font-family: "Iowan Old Style", "Palatino Linotype", Georgia, serif;
  font-size: 1.05rem;
  font-weight: 500;
  line-height: 1.2;
}
.emotion {
  padding: 2px 7px;
  border-radius: 999px;
  border: 1px solid color-mix(in srgb, var(--glyph-colour, #e8a33d) 50%, transparent);
  color: var(--gm-text, #f4efe2);
  font-size: 0.64rem;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}
.memory {
  margin: 0;
  color: var(--gm-muted, #b6c0d0);
  font-family: "Iowan Old Style", "Palatino Linotype", Georgia, serif;
  font-size: 0.86rem;
  font-style: italic;
  line-height: 1.45;
  overflow-wrap: anywhere;
}
.controls { display: flex; align-items: center; gap: 8px; margin-top: 2px; }
.play {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 6px 11px;
  border-radius: 999px;
  border: 1px solid transparent;
  background: #e8a33d;
  color: #1b1304;
  font: inherit;
  font-size: 0.72rem;
  font-weight: 600;
  cursor: pointer;
}
.play:hover { background: #f2b658; }
.play[aria-pressed="true"] { background: #fff7e6; color: #0b1320; }
.fp {
  color: var(--gm-faint, #7f8a9c);
  font-family: ui-monospace, Consolas, monospace;
  font-size: 0.64rem;
  overflow-wrap: anywhere;
}
.message {
  margin: 0;
  padding: 6px 4px;
  color: var(--gm-muted, #b6c0d0);
  font-size: 0.82rem;
  line-height: 1.5;
}
.message.error { color: #ffb2a3; }
@media (max-width: 420px) {
  .item { align-items: flex-start; }
  .stage { width: 72px; height: 72px; }
}
`;

function describeError(error: unknown): string {
  if (error instanceof GlyphmoteError) {
    return error.diagnostics
      .map((diagnostic) => `${diagnostic.code}: ${diagnostic.message}${diagnostic.hint ? ` — ${diagnostic.hint}` : ""}`)
      .join("; ");
  }
  return error instanceof Error ? error.message : String(error);
}

function shortFingerprint(fingerprint: string): string {
  if (!fingerprint.startsWith("sha256:")) return fingerprint;
  const hex = fingerprint.slice("sha256:".length);
  return `sha256:${hex.slice(0, 10)}…${hex.slice(-6)}`;
}

function mountSvg(container: HTMLElement, glyph: Glyph): void {
  const parsed = new DOMParser().parseFromString(renderGlyph(glyph), "image/svg+xml");
  const svg = parsed.documentElement;
  if (!svg || svg.nodeName.toLowerCase() === "parsererror") {
    container.textContent = glyph.name;
    return;
  }
  const imported = document.importNode(svg, true) as Element;
  const title = imported.querySelector("title");
  if (title) title.removeAttribute("id");
  imported.removeAttribute("aria-labelledby");
  imported.setAttribute("role", "img");
  imported.setAttribute("aria-label", `Glyph ${glyph.name}: ${glyph.emotion}, ${glyph.colour}, ${glyph.pulse}`);
  container.replaceChildren(imported);
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    const chunk = bytes.subarray(offset, offset + chunkSize);
    binary += String.fromCharCode(...Array.from(chunk));
  }
  return btoa(binary);
}

async function svgToPngDataUrl(svg: string, size = 512, background?: string): Promise<string> {
  const blob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  try {
    const image = new Image();
    image.decoding = "sync";
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error("Could not render SVG for PNG export."));
      image.src = url;
    });
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Canvas 2D is not available in this browser.");
    if (background) {
      context.fillStyle = background;
      context.fillRect(0, 0, size, size);
    }
    context.drawImage(image, 0, 0, size, size);
    return canvas.toDataURL("image/png");
  } finally {
    URL.revokeObjectURL(url);
  }
}

export interface GlyphmoteDataUrls {
  glyph: string;
  fingerprint: string;
  svg: string;
  png: string;
  audio: string;
}

export interface GlyphmoteDataUrlOptions {
  size?: number;
  background?: string;
}

export class GlyphmoteViewerElement extends HTMLElement {
  static get observedAttributes(): string[] {
    return ["src"];
  }

  private readonly root: ShadowRoot;
  private glyphList: Glyph[] = [];
  private currentDocument: MoteDocument | null = null;
  private errorMessage: string | null = null;
  private loadToken = 0;
  private audio: HTMLAudioElement | null = null;
  private audioUrl: string | null = null;
  private playingIndex: number | null = null;

  constructor() {
    super();
    this.root = this.attachShadow({ mode: "open" });
  }

  connectedCallback(): void {
    this.render();
    const src = this.getAttribute("src");
    if (src) void this.loadUrl(src);
  }

  disconnectedCallback(): void {
    this.stopAudio();
  }

  attributeChangedCallback(name: string, _oldValue: string | null, newValue: string | null): void {
    if (name !== "src" || !this.isConnected) return;
    if (newValue) {
      void this.loadUrl(newValue);
    } else {
      this.stopAudio();
      this.glyphList = [];
      this.currentDocument = null;
      this.errorMessage = null;
      this.render();
    }
  }

  get glyphs(): readonly Glyph[] {
    return this.glyphList;
  }

  get moteDocument(): MoteDocument | null {
    return this.currentDocument;
  }

  async loadUrl(url: string): Promise<void> {
    const token = ++this.loadToken;
    try {
      const response = await fetch(url, { cache: "no-store" });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data: unknown = await response.json();
      if (token !== this.loadToken) return;
      this.setDocument(data);
    } catch (error) {
      if (token !== this.loadToken) return;
      this.stopAudio();
      this.glyphList = [];
      this.currentDocument = null;
      this.errorMessage = describeError(error);
      this.render();
    }
  }

  setDocument(input: string | unknown): this {
    try {
      const document_ = parseDocument(input);
      this.stopAudio();
      this.currentDocument = document_;
      this.glyphList = document_.glyphs;
      this.errorMessage = null;
      this.render();
      return this;
    } catch (error) {
      this.stopAudio();
      this.currentDocument = null;
      this.glyphList = [];
      this.errorMessage = describeError(error);
      this.render();
      throw error;
    }
  }

  getSvg(index = 0): string {
    return renderGlyph(this.glyphAt(index));
  }

  getSvgDataUrl(index = 0): string {
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(this.getSvg(index))}`;
  }

  getAudioDataUrl(index = 0): string {
    const glyph = this.glyphAt(index);
    return `data:audio/wav;base64,${bytesToBase64(renderSoundWav(glyph))}`;
  }

  async getPngDataUrl(
    index = 0,
    options: GlyphmoteDataUrlOptions | number = {}
  ): Promise<string> {
    const size = typeof options === "number" ? options : options.size ?? 512;
    const background = typeof options === "number" ? undefined : options.background;
    return svgToPngDataUrl(this.getSvg(index), size, background);
  }

  async getDataUrls(index = 0, options: GlyphmoteDataUrlOptions = {}): Promise<GlyphmoteDataUrls> {
    const glyph = this.glyphAt(index);
    return {
      glyph: glyph.name,
      fingerprint: glyph.fingerprint,
      svg: this.getSvgDataUrl(index),
      png: await this.getPngDataUrl(index, options),
      audio: this.getAudioDataUrl(index),
    };
  }

  play(index = 0): void {
    this.startPlayback(index);
  }

  stop(): void {
    this.stopAudio();
  }

  private glyphAt(index: number): Glyph {
    const glyph = this.glyphList[index];
    if (!glyph) throw new Error(`No glyph loaded at index ${index}.`);
    return glyph;
  }

  private togglePlay(index: number): void {
    if (this.playingIndex === index) {
      this.stopAudio();
      return;
    }
    this.startPlayback(index);
  }

  private startPlayback(index: number): void {
    const glyph = this.glyphAt(index);
    this.stopAudio();
    const bytes = renderSoundWav(glyph);
    const blob = new Blob([bytes as unknown as BlobPart], { type: "audio/wav" });
    const url = URL.createObjectURL(blob);
    const audio = new Audio(url);
    audio.preload = "auto";
    this.audio = audio;
    this.audioUrl = url;
    this.playingIndex = index;
    this.updatePlayButtons();
    audio.addEventListener(
      "ended",
      () => {
        if (this.audio === audio) this.stopAudio();
      },
      { once: true }
    );
    audio.addEventListener(
      "error",
      () => {
        if (this.audio === audio) this.stopAudio();
      },
      { once: true }
    );
    void audio.play().catch(() => {
      if (this.audio === audio) this.stopAudio();
    });
  }

  private stopAudio(): void {
    if (!this.audio) {
      this.playingIndex = null;
      return;
    }
    const audio = this.audio;
    this.audio = null;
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
    if (this.audioUrl) {
      URL.revokeObjectURL(this.audioUrl);
      this.audioUrl = null;
    }
    this.playingIndex = null;
    this.updatePlayButtons();
  }

  private updatePlayButtons(): void {
    const buttons = this.root.querySelectorAll<HTMLButtonElement>(".play");
    for (const button of buttons) {
      const index = Number(button.dataset.index ?? "-1");
      const playing = this.playingIndex === index;
      button.setAttribute("aria-pressed", String(playing));
      button.textContent = playing ? "■ Stop" : "▶ Play voice";
    }
  }

  private render(): void {
    const style = document.createElement("style");
    style.textContent = STYLES;
    const viewer = document.createElement("div");
    viewer.className = "viewer";

    if (this.glyphList.length === 0) {
      const message = document.createElement("p");
      message.className = this.errorMessage ? "message error" : "message";
      message.textContent =
        this.errorMessage ??
        (this.getAttribute("src")
          ? "Loading glyph…"
          : "No glyph loaded. Set a src attribute or call setDocument(mote.json).");
      viewer.append(message);
    } else {
      for (let index = 0; index < this.glyphList.length; index++) {
        const glyph = this.glyphList[index]!;
        const item = document.createElement("div");
        item.className = "item";
        item.style.setProperty("--glyph-colour", glyph.colourHex);

        const stage = document.createElement("div");
        stage.className = "stage";
        const art = document.createElement("div");
        art.className = "art";
        mountSvg(art, glyph);
        stage.append(art);

        const body = document.createElement("div");
        body.className = "body";

        const top = document.createElement("div");
        top.className = "top";
        const name = document.createElement("span");
        name.className = "name";
        name.textContent = glyph.name;
        const emotion = document.createElement("span");
        emotion.className = "emotion";
        emotion.textContent = glyph.emotion;
        top.append(name, emotion);

        const memory = document.createElement("p");
        memory.className = "memory";
        memory.textContent = glyph.memory;

        const controls = document.createElement("div");
        controls.className = "controls";
        const playButton = document.createElement("button");
        playButton.type = "button";
        playButton.className = "play";
        playButton.dataset.index = String(index);
        playButton.setAttribute("aria-pressed", "false");
        playButton.textContent = "▶ Play voice";
        playButton.addEventListener("click", () => this.togglePlay(index));
        controls.append(playButton);

        const fingerprint = document.createElement("div");
        fingerprint.className = "fp";
        fingerprint.textContent = shortFingerprint(glyph.fingerprint);
        fingerprint.title = glyph.fingerprint;

        body.append(top, memory, controls, fingerprint);
        item.append(stage, body);
        viewer.append(item);
      }
    }

    this.root.replaceChildren(style, viewer);
    if (this.glyphList.length > 0) this.updatePlayButtons();
  }
}

const glyphmoteViewerApi = {
  version: PACKAGE_VERSION,
  GlyphmoteViewerElement,
  parseDocument,
  renderGlyph,
  renderSoundWav,
};

declare global {
  interface HTMLElementTagNameMap {
    "glyphmote-viewer": GlyphmoteViewerElement;
  }
}

if (typeof customElements !== "undefined" && !customElements.get("glyphmote-viewer")) {
  customElements.define("glyphmote-viewer", GlyphmoteViewerElement);
}

(globalThis as unknown as { GlyphmoteViewer?: typeof glyphmoteViewerApi }).GlyphmoteViewer = glyphmoteViewerApi;
