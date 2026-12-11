import { View, div, PathBuilder } from "gpui-kit";
import { panelGrip, panelTitle, isCollapsed, collapsedPanel, isWide, rows } from "./grip.js";
import { v_flex, h_flex } from "gpui-base";
import { exec, home, theme, window, settings, checking, notify } from "herdr";
const PROVIDERS = [
  ["claude", "Claude Code"],
  ["codex", "Codex"],
  ["agy", "Antigravity"],
];

const barColor = (t, pct) => (pct >= 90 ? t.blocked : pct >= 70 ? t.working : t.done);

const AGY_GROUPS = { "Gemini Models": "", "Claude and GPT models": "GPT " };

const durationLabel = (w) => {
  const s = w.durationS;
  if (!s) return String(w.id ?? "").split("/").pop().replace(/^weekly$/, "7d");
  return s % 86400 === 0 ? `${s / 86400}d` : `${Math.round(s / 3600)}h`;
};

const windowLabel = (w) => {
  const group = AGY_GROUPS[w.scope?.group];
  if (group !== undefined) return `${group}${durationLabel(w)}`;
  return (w.label ?? w.id) + (typeof w.scope === "string" ? ` ${w.scope}` : "");
};

export default class CcswapWatch extends View {
  init(_props, cx) {
    this.data = null;
    this.error = null;
    this.barWidths = {};
    this.noteWidth = 0;
    this.pctWidth = 0;
    this.pending = null;
    this.leads = {};
    if (checking()) return;
    cx.timer.every(15000, (cx) => {
      if (window()?.visible !== false) this.refresh(cx);
    });
    this.refresh(cx);
  }

  refresh(cx) {
    if (this.refreshing) return;
    this.refreshing = true;
    cx.spawn(async (cx) => {
      try {
        const r = await exec(`${home()}/.local/bin/ccswap`, ["list", "--json"], { timeout: 20000 });
        if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim() || `ccswap list exited with ${r.code}`);
        this.data = JSON.parse(r.stdout);
        this.error = null;
      } catch (e) {
        this.error = /ENOENT|not found|No such file/i.test(String(e?.message ?? e))
          ? "Not set up: install ccswap at ~/.local/bin/ccswap (see the herdr-config README)"
          : String(e?.message ?? e);
      } finally {
        this.refreshing = false;
      }
      cx.notify();
    });
  }

  switchTo(provider, number, cx) {
    const args = provider === "claude" ? ["switch", String(number)] : [provider, "switch", String(number)];
    cx.spawn(async (cx) => {
      let failed = null;
      try {
        const r = await exec(`${home()}/.local/bin/ccswap`, args, { timeout: 20000 });
        if (r.code !== 0) failed = (r.stderr || r.stdout).trim() || `ccswap switch exited with ${r.code}`;
      } catch (e) {
        failed = String(e?.message ?? e);
      }
      if (failed) notify({ title: "Couldn't switch account", body: failed, level: "error" });
      this.refresh(cx);
    });
  }

  usageRow(t, w, key, lead) {
    const unknown = w.pct == null;
    const pct = Math.max(0, Math.min(100, w.pct ?? 0));
    const note = w.countdown ?? "";
    const barWidth = this.barWidths[key] ?? 0;
    const pace = Number.isFinite(w.expectedPct) ? Math.max(0, Math.min(100, w.expectedPct)) : null;
    return h_flex().gap(5).items_center().pl(14)
      .child(div().min_w(Math.max(0, lead - 11)).flex_none().text_size(11).text_color(t.dim).child(windowLabel(w)))
      .child(
        div().id(`track-${key}`).relative().flex_1().min_w(0).h(5).rounded(3).bg(t.raised)
          .on_size_change((size, cx) => {
            const width = Math.round(size.width / settings().zoom);
            if (width > 0 && width !== this.barWidths[key]) {
              this.barWidths[key] = width;
              cx.notify();
            }
          })
          .when(!unknown, (el) =>
            el.child(div().absolute().top(0).left(0).h(5).rounded(3).w(Math.round((barWidth * pct) / 100)).bg(barColor(t, pct))))
          .when(pace !== null, (el) =>
            el.child(div().absolute().top(-2).left(Math.round((barWidth * pace) / 100) - 1).w(2).h(9).rounded(1).bg(t.foreground).opacity(0.7))))
      .child(
        div().id(`pct-${key}`).flex_none().ml(4).min_w(this.pctWidth).text_right().text_size(11).text_color(t.foreground)
          .on_size_change((size, cx) => {
            const width = Math.round(size.width / settings().zoom);
            if (width > this.pctWidth) {
              this.pctWidth = width;
              cx.notify();
            }
          })
          .child(unknown ? "??" : `${Math.round(pct)}%`))
      .child(
        div().id(`note-${key}`).flex_none().ml(3).min_w(this.noteWidth).text_right().text_size(11).text_color(t.muted)
          .on_size_change((size, cx) => {
            const width = Math.round(size.width / settings().zoom);
            if (width > this.noteWidth) {
              this.noteWidth = width;
              cx.notify();
            }
          })
          .child(note));
  }

  // One usage window as a ring: the fill is the share used, the dot is where steady use would be by now.
  gauge(t, w, size = 64, stroke = 6) {
    const unknown = w.pct == null;
    const pct = Math.max(0, Math.min(100, w.pct ?? 0));
    const pace = Number.isFinite(w.expectedPct) ? Math.max(0, Math.min(100, w.expectedPct)) : null;
    const r = ((size / 2 - stroke / 2) / size) * 100;
    const point = (deg) => {
      const a = (deg * Math.PI) / 180;
      return [`${50 + r * Math.sin(a)}%`, `${50 - r * Math.cos(a)}%`];
    };
    const arc = (sweep) => {
      const p = PathBuilder.stroke(stroke).move_to(...point(0));
      if (sweep >= 359.9) return p.arc_to(`${r}%`, `${r}%`, 0, false, true, ...point(180)).arc_to(`${r}%`, `${r}%`, 0, false, true, ...point(359.99)).build();
      return p.arc_to(`${r}%`, `${r}%`, 0, sweep > 180, true, ...point(sweep)).build();
    };
    const paint = (path, c) => globalThis.window.paint_path(path, c).absolute().top(0).left(0).size_full();
    const dot = pace === null ? null : (() => {
      const a = (pace * 3.6 * Math.PI) / 180, radius = size / 2 - stroke / 2;
      return div().absolute().size(6).rounded(3).bg(t.foreground).opacity(0.85)
        .left(size / 2 + radius * Math.sin(a) - 3).top(size / 2 - radius * Math.cos(a) - 3);
    })();
    return v_flex().items_center().gap(4).flex_1().min_w(0)
      .child(div().relative().size(size).flex_none()
        .child(paint(arc(360), t.raised))
        .when(!unknown && pct > 0.5, (el) => el.child(paint(arc(pct * 3.6), barColor(t, pct))))
        .when(Boolean(dot), (el) => el.child(dot))
        .child(v_flex().absolute().inset_0().items_center().justify_center()
          .child(div().text_size(14).font_semibold().text_color(t.foreground).child(unknown ? "??" : `${Math.round(pct)}%`))))
      .child(div().text_size(11).text_color(t.muted).child(windowLabel(w)))
      .child(div().text_size(10.5).text_color(t.dim).child(w.countdown ?? " "));
  }

  // Wide: an account as a tile, its windows as rings. A click asks to switch, as in the list.
  accountTile(t, provider, providerName, a) {
    const id = `${provider}-${a.number}`;
    const confirming = this.pending === id;
    const windows = a.windows?.length ? a.windows : [{ label: "??", pct: null }];
    const button = (name, label, color, action) =>
      div().id(`${name}-${id}`).px(8).py(2).rounded(5).text_size(11).text_color(color)
        .hover((s) => s.bg(t.hover))
        .on_click((_e, cx) => { cx.stop_propagation(); action(cx); })
        .child(label);
    return v_flex().id(`tile-${id}`).flex_1().min_w(0).gap(12).p(14).rounded(12)
      .bg(t.canvas)
      .when(!a.active, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)))
      .on_click((_e, cx) => this.ask(id, a, cx))
      .child(h_flex().h(20).gap(6).items_center().text_size(11)
        .child(div().text_color(t.accent).child(providerName))
        .child(div().text_color(t.dim).child(`#${a.number}`))
        .child(div().flex_1())
        .when(a.usageStatus !== "ok", (el) => el.child(div().text_size(10).text_color(t.dim).child("cached")))
        .when(Boolean(a.plan?.label), (el) => el.child(div().text_color(t.muted).child(a.plan.label))))
      .child(h_flex().gap(8).items_center().min_w(0)
        .child(div().size(7).flex_none().rounded(4).when(a.active, (el) => el.bg(t.done)).when(!a.active, (el) => el.border_1().border_color(t.dim)))
        .child(div().min_w(0).truncate().text_size(13).font_medium().text_color(t.foreground).child(a.email ?? ""))
        .when(confirming, (el) => el.child(div().flex_1())
          .child(button("cancel", "Cancel", t.muted, (cx) => { this.pending = null; cx.notify(); }))
          .child(button("switch", "Switch", t.accent, (cx) => { this.pending = null; this.switchTo(provider, a.number, cx); }))))
      .child(h_flex().gap(4).items_start().children(windows.map((w) => this.gauge(t, w))));
  }

  ask(id, a, cx) {
    if (a.active) return;
    this.pending = id;
    cx.timer.after(5000, (cx) => {
      if (this.pending !== id) return;
      this.pending = null;
      cx.notify();
    });
    cx.notify();
  }

  accountBlock(t, provider, a) {
    const email = a.email ?? "";
    const stale = a.usageStatus !== "ok";
    const id = `${provider}-${a.number}`;
    const confirming = this.pending === id;
    const button = (name, label, color, action) =>
      div().id(`${name}-${id}`).px(8).py(2).rounded(5).text_size(11).text_color(color)
        .hover((s) => s.bg(t.hover))
        .on_click((_e, cx) => {
          cx.stop_propagation();
          action(cx);
        })
        .child(label);
    return v_flex().id(`acct-${id}`).gap(4).py(6).px(8).rounded(6)
      .hover((s) => s.bg(t.hover))
      .on_click((_e, cx) => this.ask(id, a, cx))
      .child(
        h_flex().gap(8).items_center()
          .child(
            h_flex().id(`lead-${id}`).gap(8).items_center().flex_none()
              .on_size_change((size, cx) => {
                const width = Math.round(size.width / settings().zoom);
                if (width !== this.leads[id]) {
                  this.leads[id] = width;
                  cx.notify();
                }
              })
              .child(div().size(7).flex_none().rounded(4).when(a.active, el => el.bg(t.done)).when(!a.active, el => el.border_1().border_color(t.dim)))
              .child(div().text_size(12).text_color(t.dim).child(String(a.number))))
          .child(div().text_size(13).text_color(t.foreground).truncate().child(email))
          .when(a.plan?.label, (el) => el.child(div().text_size(11).text_color(t.muted).child(a.plan.label)))
          .when(stale, (el) => el.child(div().text_size(10).text_color(t.dim).child("cached")))
          .when(confirming, (el) =>
            el.child(div().flex_1())
              .child(button("cancel", "Cancel", t.muted, (cx) => {
                this.pending = null;
                cx.notify();
              }))
              .child(button("switch", "Switch", t.accent, (cx) => {
                this.pending = null;
                this.switchTo(provider, a.number, cx);
              }))))
      .children((a.windows?.length ? a.windows : [{ label: "??", pct: null }])
        .map((w, i) => this.usageRow(t, w, `${provider}-${a.number}-${w.id ?? i}`, this.leads[id] ?? 0)));
  }

  render(_cx) {
    const t = theme();
    if (isCollapsed("ccswap")) return collapsedPanel(this, "ccswap", "Accounts", t);
    const sections = [];
    if (isWide(this)) {
      // Wide: every provider's accounts in one grid of tiles, at least 260 points each.
      const tiles = PROVIDERS.flatMap(([key, title]) => (this.data?.[key]?.accounts ?? []).map((a) => this.accountTile(t, key, title, a)));
      const columns = Math.max(1, Math.min(tiles.length, Math.floor(((this.panelWidth ?? 0) - 24) / 260)));
      sections.push(v_flex().gap(10).children(rows(tiles, columns).map((row) => h_flex().gap(10).items_stretch()
        .children(row)
        .children(Array.from({ length: columns - row.length }, () => div().flex_1())))));
    } else for (const [key, title] of PROVIDERS) {
      const accounts = this.data?.[key]?.accounts ?? [];
      if (!accounts.length) continue;
      sections.push(
        v_flex().gap(2)
          .child(
            h_flex().justify_between().px(8).pb(2)
              .child(div().text_size(12).font_semibold().text_color(t.accent).child(title))
              .child(div().text_size(11).text_color(t.dim).child(`${accounts.length} account${accounts.length === 1 ? "" : "s"}`)))
          .children(accounts.map((a) => this.accountBlock(t, key, a))));
    }

    return v_flex().relative().size_full().px(12).pb(12)
      .child(h_flex().h(32).flex_none().px(2).items_center().child(panelTitle("ccswap", "Accounts", t)))
      .when(this.error, (el) => el.child(div().text_size(12).text_color(this.error.startsWith("Not set up") ? t.dim : t.blocked).child(this.error)))
      .when(!this.data && !this.error, (el) => el.child(div().text_size(12).text_color(t.dim).child("Loading…")))
      .child(v_flex().id("ccswap-list").flex_1().gap(14).pt(4).overflow_y_scrollbar().children(sections))
      .child(panelGrip(this, "ccswap", t));
  }
}
