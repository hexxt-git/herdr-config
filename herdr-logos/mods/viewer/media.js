import { div, image, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { exec, run, theme, appHome, checking } from "herdr";
import { exists, readFile, writeFile, mkdir } from "fs/promises";
import { extOf, kindOf, cacheFor, fmtBytes, fmtTime, message, sep, iconButton } from "./util.js";

const THUMBS = 12, BARS = 140, WAVE_H = 96;

async function probe(path) {
  const r = await exec("ffprobe", ["-v", "error", "-print_format", "json", "-show_format", "-show_streams", path]);
  if (r.code !== 0) throw new Error(r.stderr.trim() || "Can't read this file");
  return JSON.parse(r.stdout);
}

async function ffmpeg(args, out) {
  if (await exists(out)) return true;
  const r = await exec("ffmpeg", ["-v", "error", "-y", ...args, out], { timeout: 120000 });
  return r.code === 0 && await exists(out);
}

const SPEEDS = [0.75, 1, 1.25, 1.5, 2];

// Where each file was left (so reopening resumes there) and the audio player's loop and speed.
// One file shared by every viewer copy and by herdr-video: { pos: {path: seconds}, loop, speed }.
const STATE = () => `${appHome()}/mods/viewer/.state/media.json`;
async function readState() {
  let data = {};
  try { data = JSON.parse(await readFile(STATE(), "utf8")); } catch {}
  data.pos ??= {};
  return data;
}
export const media = {
  // Fresh from disk each time a file opens, since herdr-video writes it too.
  async load() { return (globalThis.__viewerMedia = await readState()); },
  data: () => (globalThis.__viewerMedia ??= { pos: {} }),
  // Applies one change to the cached copy and to the file as it is now on disk.
  update(change) {
    change(media.data());
    if (checking()) return;
    readState().then(async disk => {
      change(disk);
      const keys = Object.keys(disk.pos);
      for (const k of keys.slice(0, Math.max(0, keys.length - 500))) delete disk.pos[k];
      await mkdir(`${appHome()}/mods/viewer/.state`, { recursive: true });
      await writeFile(STATE(), JSON.stringify(disk));
    }).catch(() => {});
  },
};
export const positions = {
  get: path => Number(media.data().pos[path]) || 0,
  set: (path, s) => media.update(d => { if (s > 1) d.pos[path] = Math.round(s); else delete d.pos[path]; }),
};

// ffplay without a window, restarted at an offset to seek or change speed; the clock is ours.
class Player {
  constructor(path) { this.path = path; this.pid = null; this.offset = 0; this.started = 0; this.speed = 1; }
  get playing() { return this.pid !== null; }
  position() { return this.playing ? this.offset + (Date.now() - this.started) / 1000 * this.speed : this.offset; }
  async play(from) {
    await this.kill();
    this.offset = from;
    const r = await exec("sh", ["-c", 'ffplay -nodisp -autoexit -loglevel quiet -ss "$2" -af "atempo=$3" "$1" </dev/null >/dev/null 2>&1 & echo $!',
      "viewer-play", this.path, String(from), String(this.speed)]);
    this.pid = r.stdout.trim() || null;
    this.started = Date.now();
  }
  async pause() {
    if (!this.playing) return;
    this.offset = this.position();
    await this.kill();
  }
  async kill() {
    const pid = this.pid;
    this.pid = null;
    if (pid) await exec("kill", [pid]).catch(() => {});
  }
}

class MediaKind {
  constructor(v) {
    this.v = v;
    this.ext = extOf(v.path);
  }

  async load(cx) {
    try {
      if (this.v.on) throw new Error("Media on other machines can't be played yet");
      this.cache = await cacheFor(this.v.path);
      this.info = await probe(this.v.path);
      this.duration = Number(this.info.format?.duration) || 0;
      this.stream = this.info.streams?.find(s => s.codec_type === this.mainType && !s.disposition?.attached_pic);
      await this.prepare(cx);
    } catch (e) {
      this.error = String(e?.message ?? e);
    }
    cx.notify();
  }

  out(name) { return { abs: `${this.cache.abs}/${name}`, rel: `${this.cache.rel}/${name}` }; }

  seekFrom(e, width) {
    const x = e.local_position?.x ?? 0;
    return Math.max(0, Math.min(1, x / Math.max(1, width))) * this.duration;
  }

  bar(t, id, progress, width, onSeek) {
    return div().id(id).relative().w(width).h(14).flex_none().cursor_pointer()
      .on_mouse_down("left", (e, cx) => onSeek(this.seekFrom(e, width), cx))
      .child(div().absolute().left(0).right(0).top(5).h(4).rounded(2).bg(t.raised))
      .child(div().absolute().left(0).top(5).h(4).rounded(2).bg(t.accent).w(Math.max(0, width * progress)))
      .child(div().absolute().top(2).size(10).rounded(5).bg(t.foreground).left(Math.max(0, width * progress - 5)));
  }
}

export class AudioKind extends MediaKind {
  get mainType() { return "audio"; }

  async prepare(cx) {
    this.player = new Player(this.v.path);
    const tags = { ...(this.info.format?.tags ?? {}), ...(this.stream?.tags ?? {}) };
    const tag = k => Object.entries(tags).find(([key]) => key.toLowerCase() === k)?.[1];
    this.title = tag("title");
    this.artist = tag("artist") ?? tag("album_artist");
    this.album = tag("album");
    if (this.info.streams?.some(s => s.disposition?.attached_pic)) {
      const cover = this.out("cover.jpg");
      if (await ffmpeg(["-i", this.v.path, "-an", "-map", "0:v:0", "-frames:v", "1"], cover.abs)) { this.cover = cover.rel; this.v.pictureAdded(); }
    }
    const prefs = await media.load();
    const saved = positions.get(this.v.path);
    if (saved < this.duration - 2) this.player.offset = saved;
    this.loop = Boolean(prefs.loop);
    this.player.speed = SPEEDS.includes(prefs.speed) ? prefs.speed : 1;
    cx.notify();
    this.findSiblings(cx);
    if (this.v.autoplay) {
      this.v.autoplay = false;
      await this.player.play(this.player.offset);
      cx.notify();
    }
    await this.loadBars(cx);
  }

  // From the view's clock: moves the playhead while something plays, ends or loops the track,
  // and keeps the resume point every 5 s.
  tick(cx, n) {
    const p = this.player;
    if (!p?.playing) return false;
    if (n % 20 === 0) positions.set(this.v.path, p.position());
    if (p.position() >= this.duration && !this.ending) {
      this.ending = true;
      cx.spawn(async cx => {
        if (this.loop) await p.play(0);
        else { await p.kill(); p.offset = 0; positions.set(this.v.path, 0); }
        this.ending = false;
        cx.notify();
      });
    }
    return true;
  }

  findSiblings(cx) {
    const dir = this.v.path.slice(0, this.v.path.lastIndexOf("/"));
    cx.spawn(async cx => {
      const r = await exec("ls", ["-1", dir]).catch(() => null);
      if (!r || r.code !== 0) return;
      this.siblings = r.stdout.split("\n").filter(n => n && !n.startsWith(".") && kindOf(n) === "audio")
        .sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" })).map(n => `${dir}/${n}`);
      cx.notify();
    });
  }

  // Another track in this folder; it starts playing if this one was.
  step(by, cx) {
    const list = this.siblings ?? [], i = list.indexOf(this.v.path);
    if (i < 0 || list.length < 2) return;
    const was = this.player?.playing;
    if (this.player) positions.set(this.v.path, this.player.position());
    this.v.showFile(list[(i + by + list.length) % list.length], cx);
    if (was) this.v.autoplay = true;
  }

  setSpeed(cx) {
    const p = this.player;
    p.speed = SPEEDS[(SPEEDS.indexOf(p.speed) + 1) % SPEEDS.length];
    media.update(d => { d.speed = p.speed; });
    if (p.playing) { const at = p.position(); cx.spawn(async cx => { await p.play(at); cx.notify(); }); }
    cx.notify();
  }

  setLoop(cx) {
    this.loop = !this.loop;
    const loop = this.loop;
    media.update(d => { d.loop = loop; });
    cx.notify();
  }

  // RMS loudness per bar from ffmpeg's astats, drawn as native bars.
  async loadBars(cx) {
    const per = Math.max(64, Math.round(8000 * this.duration / BARS));
    const r = await exec("ffmpeg", ["-v", "error", "-i", this.v.path, "-ac", "1", "-af",
      `aresample=8000,asetnsamples=n=${per}:p=0,astats=metadata=1:reset=1,ametadata=print:key=lavfi.astats.Overall.RMS_level:file=-`,
      "-f", "null", "-"], { timeout: 120000 }).catch(() => null);
    const db = [...(r?.stdout ?? "").matchAll(/RMS_level=(-?[\d.]+|-inf)/g)].map(m => m[1] === "-inf" ? -90 : Number(m[1]));
    if (!db.length) return;
    const amp = db.map(d => 10 ** (d / 20)), top = Math.max(...amp) || 1;
    this.bars = amp.map(a => Math.max(0.05, Math.min(1, a / top)));
    cx.notify();
  }

  toggle(cx) {
    if (!this.player) return;
    cx.spawn(async cx => {
      if (this.player.playing) { await this.player.pause(); positions.set(this.v.path, this.player.offset); }
      else await this.player.play(this.player.offset >= this.duration - 0.2 ? 0 : this.player.offset);
      cx.notify();
    });
  }

  seek(to, cx) {
    if (!this.player) return;
    to = Math.max(0, Math.min(this.duration, to));
    if (!this.player.playing) { this.player.offset = to; cx.notify(); return; }
    cx.spawn(async cx => { await this.player.play(to); cx.notify(); });
  }

  key(e, cx) {
    if (!this.player) return;
    if (e.key === "space") { if (!e.is_held) this.toggle(cx); }
    else if (e.key === "left") this.seek(Math.max(0, this.player.position() - 5), cx);
    else if (e.key === "right") this.seek(Math.min(this.duration, this.player.position() + 5), cx);
    else if (e.key === "n") this.step(1, cx);
    else if (e.key === "p") this.step(-1, cx);
    else if (e.key === "l") this.setLoop(cx);
    else if (e.key === "s") this.setSpeed(cx);
  }

  command(c, cx) {
    if (c === "play" || c === "toggle") this.toggle(cx);
    else if (c === "next") this.step(1, cx);
    else if (c === "previous") this.step(-1, cx);
    else if (c === "loop") this.setLoop(cx);
    else if (c === "speed") this.setSpeed(cx);
  }

  close() {
    if (this.player?.playing) positions.set(this.v.path, this.player.position());
    return this.player?.kill();
  }

  body(t, cx) {
    if (this.error) return message(t, "Can't play this file", this.error);
    if (!this.player) return message(t, "Loading…");
    const width = Math.max(200, Math.min(820, this.v.size.width - 64));
    const pos = Math.min(this.player.position(), this.duration), progress = this.duration ? pos / this.duration : 0;
    const name = this.title ?? this.v.path.split("/").pop();
    const art = div().size(112).flex_none().rounded(10).overflow_hidden().bg(t.raised).flex().items_center().justify_center()
      .child(this.cover ? image(this.cover).size_full() : svg("mods/viewer/music.svg").size(40).text_color(t.dim));
    const bars = this.bars ?? [], step = width / Math.max(1, bars.length), played = progress * bars.length;
    const wave = h_flex().id("wave").relative().w(width).h(WAVE_H).flex_none().items_center().cursor_pointer()
      .on_mouse_down("left", (e, cx) => this.seek(this.seekFrom(e, width), cx))
      .when(!bars.length, el => el.child(div().w_full().h(2).rounded(1).bg(t.raised)))
      .children(bars.map((b, i) => div().flex_1().min_w(0).h_full().flex().items_center().justify_center()
        .child(div().w(Math.max(1.5, step * 0.62)).h(Math.max(3, b * WAVE_H)).rounded(2).bg(i < played ? t.accent : t.muted).opacity(i < played ? 1 : 0.45))));
    const playing = this.player.playing, many = (this.siblings?.length ?? 0) > 1;
    const play = div().id("play").size(40).flex_none().rounded(20).bg(t.solid).text_color(t.solid_foreground)
      .flex().items_center().justify_center().cursor_pointer().hover(s => s.opacity(0.85))
      .tooltip(playing ? "Pause (Space)" : "Play (Space)").accessibility_label(playing ? "Pause" : "Play")
      .on_click((_e, cx) => this.toggle(cx))
      .child(svg(`mods/viewer/${playing ? "pause" : "play"}.svg`).size(16));
    const skip = (id, icon, label, by) => iconButton(t, id, `mods/viewer/icons/${icon}.svg`, label, cx => this.step(by, cx), 28);
    const loop = div().id("loop").size(28).flex_none().rounded(6).flex().items_center().justify_center().cursor_pointer()
      .text_color(this.loop ? t.accent : t.muted).hover(s => s.bg(t.hover))
      .tooltip(`Repeat: ${this.loop ? "on" : "off"} (L)`).accessibility_label(`Repeat ${this.loop ? "on" : "off"}`)
      .on_click((_e, cx) => this.setLoop(cx))
      .child(svg("mods/viewer/icons/repeat.svg").size(14));
    const speed = div().id("speed").h(24).px(7).flex_none().rounded(6).flex().items_center().cursor_pointer()
      .text_size(12).text_color(this.player.speed === 1 ? t.muted : t.foreground).hover(s => s.bg(t.hover))
      .tooltip("Playback speed (S)").accessibility_label(`Speed ${this.player.speed} times`)
      .on_click((_e, cx) => this.setSpeed(cx))
      .child(`${this.player.speed}×`);
    return v_flex().size_full().items_center().justify_center().gap(28).p(32)
      .child(h_flex().w(width).gap(20).items_center()
        .child(art)
        .child(v_flex().flex_1().min_w(0).gap(4)
          .child(div().text_size(20).font_semibold().truncate().child(name))
          .when(Boolean(this.artist || this.album), el => el.child(div().text_size(14).text_color(t.muted).truncate().child([this.artist, this.album].filter(Boolean).join(" · "))))))
      .child(wave)
      .child(h_flex().w(width).items_center().gap(8)
        .when(many, el => el.child(skip("prev", "skip-back", "Previous track (P)", -1)))
        .child(play)
        .when(many, el => el.child(skip("next", "skip-forward", "Next track (N)", 1)))
        .child(div().ml(8).text_size(12.5).text_color(t.muted).child(`${fmtTime(pos)} / ${fmtTime(this.duration)}`))
        .child(div().flex_1())
        .child(speed)
        .child(loop));
  }

  status() {
    const s = this.stream, left = [];
    if (s) left.push(div().child(s.codec_name?.toUpperCase() ?? this.ext.toUpperCase()));
    if (s?.sample_rate) left.push(div().child(`${(Number(s.sample_rate) / 1000).toFixed(1)} kHz`));
    if (s?.channels) left.push(div().child(s.channels === 1 ? "Mono" : s.channels === 2 ? "Stereo" : `${s.channels} ch`));
    const rate = Number(this.info?.format?.bit_rate);
    if (rate) left.push(div().child(`${Math.round(rate / 1000)} kbps`));
    if (this.cache) left.push(div().child(fmtBytes(this.cache.size)));
    return { left, right: [] };
  }
}

export class VideoKind extends MediaKind {
  get mainType() { return "video"; }

  async prepare(cx) {
    const s = this.stream;
    if (!s) throw new Error("No video stream in this file");
    const rot = Math.abs(Number(s.side_data_list?.find(d => d.rotation !== undefined)?.rotation ?? s.tags?.rotate ?? 0)) % 180 === 90;
    this.w = rot ? s.height : s.width;
    this.h = rot ? s.width : s.height;
    const [n, d] = String(s.avg_frame_rate ?? "0/1").split("/").map(Number);
    this.fps = d ? n / d : 0;
    this.thumbs = [];
    await media.load();
    const saved = positions.get(this.v.path);
    this.at = saved && saved < this.duration - 2 ? saved : Math.min(this.duration * 0.1, 3);
    await this.showNow(this.at, cx);
    for (let i = 0; i < THUMBS; i++) {
      const time = this.duration * (i + 0.5) / THUMBS, out = this.out(`t${i}.jpg`);
      if (await ffmpeg(["-ss", time.toFixed(3), "-i", this.v.path, "-frames:v", "1", "-vf", "scale=320:-2", "-q:v", "4"], out.abs)) { this.thumbs[i] = { time, src: out.rel }; this.v.pictureAdded(); }
      cx.notify();
    }
  }

  show(time, cx) {
    cx.spawn(async cx => this.showNow(time, cx));
  }

  async showNow(time, cx) {
    this.at = time;
    const ms = Math.round(time * 1000), out = this.out(`f${ms}.jpg`);
    cx.notify();
    if (await ffmpeg(["-ss", time.toFixed(3), "-i", this.v.path, "-frames:v", "1", "-vf", "scale='min(1920,iw)':-2", "-q:v", "3"], out.abs) && this.at === time) {
      this.frame = out.rel;
      this.v.pictureAdded();
      cx.notify();
    }
  }

  // Plays in a tab of its own: herdr-video draws the frames in a terminal with Kitty graphics.
  play() {
    run("tab.new", { name: this.v.path.split("/").pop(), argv: [`${appHome()}/mods/viewer/herdr-video`, this.v.path, "--start", String(this.at ?? 0)] });
  }

  key(e, cx) {
    const step = e.modifiers?.shift ? 10 : 1;
    if (e.key === "space") { if (!e.is_held) this.play(); }
    else if (e.key === "left") this.show(Math.max(0, this.at - step), cx);
    else if (e.key === "right") this.show(Math.min(this.duration - 0.05, this.at + step), cx);
  }

  body(t) {
    if (this.error) return message(t, "Can't show this video", this.error);
    if (!this.w) return message(t, "Loading…");
    const { width, height } = this.v.size;
    const stripH = 58, controls = 44, availW = Math.max(100, width - 48), availH = Math.max(80, height - stripH - controls - 48);
    const z = Math.min(1, availW / this.w, availH / this.h), fw = this.w * z, fh = this.h * z;
    const thumbW = Math.round(46 * this.w / this.h), barW = Math.max(120, Math.min(width - 48, 1100) - 44 - 16 - 120);
    return v_flex().size_full().items_center().px(24).pt(24).pb(12).gap(12)
      .child(div().flex_1().min_h(0).w_full().flex().items_center().justify_center()
        .child(div().id("frame").w(fw).h(fh).flex_none().rounded(6).overflow_hidden().bg("#000000").shadow_md().cursor_pointer()
          .accessibility_label(`Play from ${fmtTime(this.at)}`)
          .on_click(() => this.play())
          .when(Boolean(this.frame), el => el.child(image(this.frame).size_full()))))
      .child(h_flex().w_full().max_w(1100).h(controls).flex_none().gap(16).items_center()
        .child(div().id("play").size(36).flex_none().rounded(18).bg(t.solid).text_color(t.solid_foreground)
          .flex().items_center().justify_center().cursor_pointer().hover(s => s.opacity(0.85)).tooltip("Play (Space)").accessibility_label("Play")
          .on_click(() => this.play()).child(svg("mods/viewer/play.svg").size(15)))
        .child(this.bar(t, "scrub", this.duration ? this.at / this.duration : 0, barW, (to, cx) => this.show(to, cx)))
        .child(div().w(120).flex_none().text_right().text_size(12.5).text_color(t.muted).child(`${fmtTime(this.at)} / ${fmtTime(this.duration)}`)))
      .child(h_flex().id("strip").w_full().max_w(1100).h(stripH).flex_none().gap(4).overflow_x_scroll()
        .children(this.thumbs.map((th, i) => th && div().id(`thumb-${i}`).w(thumbW).h(46).flex_none().rounded(4).overflow_hidden().cursor_pointer()
          .border_2().border_color(Math.abs(th.time - this.at) < this.duration / THUMBS / 2 ? t.accent : "#00000000")
          .accessibility_label(`Show ${fmtTime(th.time)}`)
          .on_click((_e, cx) => this.show(th.time, cx))
          .child(image(th.src).size_full())).filter(Boolean)));
  }

  status(t) {
    const s = this.stream, left = [];
    if (this.w) left.push(div().child(`${this.w} × ${this.h}`));
    if (s?.codec_name) left.push(div().child(s.codec_name.toUpperCase()));
    if (this.fps) left.push(div().child(`${Math.round(this.fps * 100) / 100} fps`));
    if (this.duration) left.push(div().child(fmtTime(this.duration)));
    if (this.cache) left.push(div().child(fmtBytes(this.cache.size)));
    return { left, right: [] };
  }
}
