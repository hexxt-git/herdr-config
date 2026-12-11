import { View, div, svg } from "gpui-kit";
import { panelGrip } from "./grip.js";
import { v_flex, h_flex, Scrollbar } from "gpui-base";
import { spaces, panes, focused, exec, theme } from "herdr";

const REFRESH_MS = 60000;
const FIELDS = "number,title,headRefName,isDraft,url,reviewDecision,author,updatedAt,statusCheckRollup";

function location() {
  const space = spaces().find((s) => s.active), f = focused();
  const pane = f?.pane ? panes().find((p) => p.pane === f.pane) : null;
  const on = f?.pane === null ? (f.terminal?.includes("/") ? f.terminal.split("/")[0] : null) : space?.machine ?? null;
  return { cwd: pane?.cwd || f?.cwd || space?.folder, on };
}

function ago(iso) {
  const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))}m`;
  if (s < 86400) return `${Math.round(s / 3600)}h`;
  return `${Math.round(s / 86400)}d`;
}

// "pass" | "fail" | "run" | null
function checks(pr) {
  const list = pr.statusCheckRollup ?? [];
  if (!list.length) return null;
  if (list.some((c) => c.conclusion === "FAILURE" || c.conclusion === "CANCELLED" || c.state === "FAILURE" || c.state === "ERROR")) return "fail";
  if (list.some((c) => (c.status && c.status !== "COMPLETED") || c.state === "PENDING")) return "run";
  return "pass";
}

function state(pr) {
  if (pr.isDraft) return "draft";
  if (pr.reviewDecision === "APPROVED") return "approved";
  if (pr.reviewDecision === "CHANGES_REQUESTED") return "changes";
  return "review";
}

const LABEL = { draft: "Draft", approved: "Approved", changes: "Changes requested", review: "Needs review" };
const CHECK_LABEL = { pass: "Checks pass", fail: "Checks fail", run: "Checks running" };

export default class OpenPrs extends View {
  init(_props, cx) {
    this.prs = [];
    this.error = null;
    this.loading = false;
    this.key = null;
    this.nextAt = 0;
    cx.spawn(async (cx) => { for (;;) { await cx.sleep(REFRESH_MS); cx.notify(); } });
  }

  refresh(cx) {
    const { cwd, on } = location();
    const key = JSON.stringify([cwd, on]);
    if (this.loading || (key === this.key && Date.now() < this.nextAt)) return;
    if (!cwd) return;
    this.key = key;
    this.loading = true;
    this.nextAt = Date.now() + REFRESH_MS;
    cx.spawn(async (cx) => {
      try {
        const repo = await exec("git", ["rev-parse", "--is-inside-work-tree"], { cwd, on, timeout: 5000 });
        if (this.key !== key) return;
        this.notRepo = repo.code !== 0;
        if (this.notRepo) { this.error = null; this.prs = []; return; }
        const r = await exec("gh", ["pr", "list", "--state", "open", "--json", FIELDS], { cwd, on });
        if (this.key !== key) return;
        if (r.code !== 0) { this.error = r.stderr.trim().split("\n")[0] || "gh failed"; this.prs = []; }
        else { this.error = null; this.prs = JSON.parse(r.stdout); }
      } catch (e) {
        if (this.key === key) this.error = String(e);
      } finally {
        this.loading = false;
        cx.notify();
      }
    });
  }

  tone(t, kind) {
    return { draft: t.dim, approved: t.ansi2, changes: t.ansi1, review: t.blocked, pass: t.ansi2, fail: t.ansi1, run: t.blocked }[kind];
  }

  chip(text, color) {
    return div().px(6).py(1).rounded(10).bg(color + "22").text_color(color).text_size(10.5).flex_none().child(text);
  }

  card(pr, t) {
    const st = state(pr), ck = checks(pr);
    return v_flex().id(`pr-${pr.number}`).flex_none().rounded(10).cursor_pointer().on_click(() => { exec("open", [pr.url]).catch(() => {}); })
      .p(10).gap(6).bg(t.canvas).hover((s) => s.bg(t.chrome))
      .child(div().font_medium().child(pr.title))
      .child(h_flex().gap(6).items_center().text_size(11).text_color(t.dim)
        .child(div().flex_none().child(`#${pr.number}`))
        .child(div().flex_1().min_w(0).truncate().child(pr.headRefName)))
      .child(h_flex().gap(6).items_center()
        .child(this.chip(LABEL[st], this.tone(t, st)))
        .when(ck, (e) => e.child(this.chip(CHECK_LABEL[ck], this.tone(t, ck))))
        .child(div().flex_1())
        .child(div().text_size(10.5).text_color(t.dim).child(`${pr.author?.login ?? ""} · ${ago(pr.updatedAt)}`)));
  }

  render(cx) {
    this.refresh(cx);
    const t = theme();
    return v_flex().id("open-prs").relative().size_full().min_h(0).overflow_hidden().text_color(t.foreground).text_size(13)
      .child(h_flex().h(32).flex_none().px(14).gap(8).items_center().text_size(12.5)
        .child(div().font_medium().child("Open PRs"))
        .child(div().px(5).py(1).rounded(4).border_1().border_color(t.border).text_size(10).text_color(t.muted).child(String(this.prs.length)))
        .child(div().flex_1())
        .child(div().id("open-prs-reload").px(8).py(2).rounded(6).cursor_pointer().text_size(11).text_color(t.dim).hover((s) => s.bg(t.hover))
          .on_click((_e, cx) => { this.nextAt = 0; this.refresh(cx); cx.notify(); }).child(this.loading ? svg("mods/workspace-chrome/spinner.svg").size(11).spin(900) : "Refresh")))
      .child(div().flex_1().min_h(0).relative()
        .child(v_flex().id("open-prs-list").absolute().inset_0().overflow_y_scroll()
          .child(this.prs.length
            ? v_flex().gap(8).p(8).children(this.prs.map((pr) => this.card(pr, t)))
            : div().p(8).text_color(this.error ? t.ansi1 : t.dim).child(this.error || (this.loading ? "Loading PRs…" : "No open PRs"))))
        .child(Scrollbar.vertical("open-prs-list").absolute().inset_0()))
      .when(Boolean(this.notRepo), el => el.child(div().absolute().left(0).right(0).bottom(0).top(32).bg(t.background).flex().items_center().justify_center().text_size(12.5).text_color(t.dim).child("Not a git repo")))
      .child(panelGrip(this, "prs", t));
  }
}
