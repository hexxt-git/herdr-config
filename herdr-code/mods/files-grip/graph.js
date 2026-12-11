// Source Control's commit graph, as VS Code's Graph section: the current branch and its upstream (or every
// branch), one row per commit with its lane lines, branch tags and subject. A click opens the commit.
import { div, svg, PathBuilder } from "gpui-kit";
import { h_flex } from "gpui-base";
import { checking } from "herdr";
import { parseGraphLog, graphLayout, relTime } from "./git.js";
import { git, openFile, icon } from "./repo.js";
import { I, iconButton, sectionHeader, emptyNote, spinner, look } from "./ui.js";

const ROW = 26, LANE = 14, MAX = 200;
const FORMAT = "--format=%H%x1f%P%x1f%an%x1f%at%x1f%D%x1f%s%x1e";
// Full ref names in %D, so a local "feat/x" isn't mistaken for a remote branch.
const DECORATE = "--decorate=full";

export class Graph {
  constructor(panel) {
    this.p = panel;
    this.open = checking() || localStorage.getItem("graph.open") !== "0";
    this.all = !checking() && localStorage.getItem("graph.all") === "1";
    this.commits = null;
    this.rows = null;
    this.key = null;
  }

  visit() { this.commits = null; this.rows = null; this.key = null; this.error = null; }

  // After each status scan: reload when HEAD, the upstream or the scope moved.
  scanned(cx) {
    const b = this.p.git?.branch;
    const key = JSON.stringify([this.p.repo?.root, b?.oid, b?.upstream, b?.ahead, b?.behind, this.all]);
    if (this.open && key !== this.key) { this.key = key; this.load(cx); }
  }

  load(cx) {
    const repo = this.p.repo, b = this.p.git?.branch;
    if (!repo || this.loading) return;
    this.loading = true;
    cx.spawn(async cx => {
      try {
        // Not --all: that takes in refs/stash and the stash's own internal commits.
        const scope = this.all ? ["HEAD", "--branches", "--remotes", "--tags"] : ["HEAD", ...(b?.upstream ? ["@{upstream}"] : [])];
        const r = await git(repo.root, repo.on, ["log", "--topo-order", DECORATE, "-n", String(MAX), FORMAT, ...scope, "--"]);
        if (this.p.repo !== repo) return;
        if (r.code !== 0) { this.error = r.stderr.includes("does not have any commits") ? "No commits yet" : r.stderr.trim().split("\n")[0]; this.commits = []; this.rows = []; return; }
        this.error = null;
        this.commits = parseGraphLog(r.stdout);
        this.rows = graphLayout(this.commits);
      } catch (e) { this.error = String(e?.message ?? e); }
      finally { this.loading = false; cx.notify(); }
    });
  }

  toggle(cx) {
    this.open = !this.open;
    if (!checking()) localStorage.setItem("graph.open", this.open ? "1" : "0");
    if (this.open) { this.key = null; this.scanned(cx); }
    cx.notify();
  }

  setScope(all, cx) {
    this.all = all;
    if (!checking()) localStorage.setItem("graph.all", all ? "1" : "0");
    this.key = null;
    this.scanned(cx);
    cx.notify();
  }

  openCommit(c, cx) {
    const repo = this.p.repo;
    cx.spawn(async () => {
      await openFile({ path: `${repo.root}/#${c.sha}`, on: repo.on, root: repo.root, keep: false, view: "commit",
        props: { commit: c.sha }, name: c.sha.slice(0, 7), icon: icon("x.diff", false, false), paneName: `${c.sha.slice(0, 7)}  ·  ${c.subject}` });
    });
  }

  // One row's lines and dot, painted at lane positions.
  cell(t, row, c, colors) {
    const color = lane => colors[lane % colors.length];
    const x = lane => lane * LANE + LANE / 2;
    const paths = row.segs.map(s => {
      const x1 = x(s.from), y1 = s.y1 * ROW, x2 = x(s.to), y2 = s.y2 * ROW;
      const b = PathBuilder.stroke(1.6).move_to(x1, y1);
      if (x1 === x2) b.line_to(x2, y2);
      else {
        // One quarter ellipse across the whole gap and half row (0.5523: the cubic's circle handle), so a
        // bend turns evenly however many lanes it crosses. Into a commit it leaves its lane downwards and
        // meets the dot from the side; out of one it leaves the dot sideways and arrives in its lane downwards.
        const k = 0.5523;
        if (y1 === 0) b.cubic_bezier_to(x2, y2, x1, y1 + (y2 - y1) * k, x2 - (x2 - x1) * k, y2);
        else b.cubic_bezier_to(x2, y2, x1 + (x2 - x1) * k, y1, x2, y2 - (y2 - y1) * k);
      }
      return globalThis.window.paint_path(b.build(), color(s.lane)).absolute().top(0).left(0).size_full();
    });
    const merge = c.parents.length > 1, dot = c.head ? 10 : merge ? 8 : 7;
    const at = color(row.col);
    return div().relative().w(Math.max(1, row.width) * LANE).h(ROW).flex_none()
      .children(paths)
      .child(div().absolute().size(dot).rounded(dot / 2).top(ROW / 2 - dot / 2).left(x(row.col) - dot / 2)
        .when(c.head || merge, el => el.border_2().border_color(at).bg(t.background))
        .when(!c.head && !merge, el => el.bg(at)));
  }

  badge(t, ref, color) {
    const tag = ref.kind === "tag", remote = ref.kind === "remote", name = ref.name;
    return h_flex().h(17).flex_none().px(5).gap(3).items_center().rounded(5).text_size(10.5)
      .bg(look(t).field).text_color(t.muted).max_w(96)
      .child(svg(I(tag ? "tag" : remote ? "cloud" : "git-branch")).size(10).flex_none().text_color(color))
      .child(div().min_w(0).truncate().child(name));
  }

  render(t, cx) {
    const header = sectionHeader(t, {
      id: "scm-group-graph", label: this.all ? "Graph · all branches" : "Graph", open: this.open, hovered: this.hover,
      onHover: (h, cx) => { this.hover = h; cx.notify(); },
      onToggle: cx => this.toggle(cx),
      actions: [
        iconButton(t, "graph-scope", I("git-branch"), this.all ? "Show the current branch only" : "Show all branches", cx => this.setScope(!this.all, cx), { size: 20, iconSize: 13 }),
      ],
    });
    if (!this.open) return [header];
    if (!this.rows) return [header, h_flex().h(ROW).px(10).child(spinner(t, 12))];
    if (this.error || !this.rows.length) return [header, emptyNote(t, this.error ?? "No commits")];
    const colors = [t.ansi4, t.ansi3, t.ansi5, t.ansi2, t.ansi1, t.ansi6];
    const branch = this.p.git?.branch?.head;
    const rows = this.commits.map((c, i) => {
      const row = this.rows[i], color = colors[row.col % colors.length];
      // The current branch first; one tag shown, the rest counted (and listed in the tooltip).
      const mine = r => r.kind === "branch" && r.name === branch;
      const refs = [...c.refs].sort((a, b) => mine(b) - mine(a));
      return h_flex().id(`graph-${c.sha}`).h(ROW).flex_none().pl(6).pr(6).gap(6).items_center().rounded(6).cursor_pointer()
        .hover(s => s.bg(t.hover))
        .tooltip(`${c.sha.slice(0, 7)} · ${c.author} · ${relTime(c.time)}${refs.length ? `\n${refs.map(r => r.name).join(", ")}` : ""}\n${c.subject}`)
        .on_click((_e, cx) => this.openCommit(c, cx))
        .child(this.cell(t, row, c, colors))
        .child(div().flex_1().min_w(0).truncate().text_color(c.head ? t.foreground : t.muted).when(c.head, el => el.font_medium()).child(c.subject))
        .children(refs.slice(0, 1).map(r => this.badge(t, r, color)))
        .when(refs.length > 1, el => el.child(div().flex_none().text_size(10.5).text_color(t.dim).child(`+${refs.length - 1}`)));
    });
    return [header, ...rows, ...(this.commits.length >= MAX ? [emptyNote(t, `Showing the latest ${MAX} commits`)] : [])];
  }
}
