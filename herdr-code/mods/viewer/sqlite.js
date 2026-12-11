// SQLite databases, read-only: tables and views on the left, rows in a grid, and a query box.
// sqlite3 runs with -readonly, so a query can't change the file.
import { div, svg, uniform_list } from "gpui-kit";
import { v_flex, h_flex, Scrollbar, InputState, Input } from "gpui-base";
import { exec, settings, notify } from "herdr";
import { fmtBytes, chip, message, sep } from "./util.js";

const PAGE = 500, ROW = 26, HEAD = 30, COL = 180, NUM = 56, SIDE = 220;
const q = name => `"${name.replace(/"/g, '""')}"`;

export class SqliteKind {
  constructor(v) {
    this.v = v;
    this.sql = InputState.new({ placeholder: "Query, read-only: SELECT … then Enter" });
    this.sql.on("submit", (_e, cx) => this.runQuery(cx));
    this.sx = 0;
  }

  close() {
    this.sql.release();
  }

  async sqlite(sql, json = true) {
    const args = ["-readonly", "-bail", ...(json ? ["-json"] : []), this.v.path, sql];
    const r = await exec("sqlite3", args, { on: this.v.on, timeout: 60000 });
    if (r.code !== 0) throw new Error(r.stderr.trim().replace(/^(Parse )?error[^:]*:\s*/i, "") || "Query failed");
    if (!json) return r.stdout;
    return r.stdout.trim() ? JSON.parse(r.stdout) : [];
  }

  async load(cx) {
    try {
      const st = await exec("stat", ["-f", "%z", this.v.path], { on: this.v.on });
      this.bytes = st.code === 0 ? Number(st.stdout.trim()) : null;
      this.tables = await this.sqlite("SELECT name, type FROM sqlite_schema WHERE type IN ('table','view') AND name NOT LIKE 'sqlite_%' ORDER BY type, name");
      for (const t of this.tables) {
        const r = await this.sqlite(`SELECT count(*) AS n FROM ${q(t.name)}`).catch(() => [{ n: null }]);
        t.count = r[0]?.n;
      }
      if (this.tables.length) await this.openTable(this.tables[0].name, cx);
    } catch (e) {
      this.error = String(e?.message ?? e);
    } finally {
      cx.notify();
    }
  }

  async columns(name) {
    const info = await this.sqlite(`SELECT name FROM pragma_table_info('${name.replace(/'/g, "''")}')`).catch(() => []);
    return info.map(c => c.name);
  }

  async openTable(name, cx) {
    this.table = name;
    this.queryMode = false;
    this.queryError = null;
    this.offset = 0;
    this.cols = await this.columns(name);
    await this.page(cx);
  }

  async page(cx) {
    try {
      const rows = await this.sqlite(`SELECT * FROM ${q(this.table)} LIMIT ${PAGE} OFFSET ${this.offset}`);
      if (!this.cols.length && rows[0]) this.cols = Object.keys(rows[0]);
      this.result = { cols: this.cols, rows: rows.map(r => this.cols.map(c => r[c])) };
      this.sx = 0;
    } catch (e) {
      this.result = { cols: [], rows: [] };
      this.queryError = String(e?.message ?? e);
    }
    cx.notify();
  }

  runQuery(cx) {
    const sql = this.sql.value().trim();
    if (!sql) return;
    cx.spawn(async cx => {
      this.running = true;
      cx.notify();
      try {
        const out = await this.sqlite(sql.replace(/;\s*$/, ""));
        const cols = out[0] ? Object.keys(out[0]) : [];
        this.result = { cols, rows: out.slice(0, 5000).map(r => cols.map(c => r[c])) };
        this.queryMode = true;
        this.queryError = null;
        this.truncatedQuery = out.length > 5000;
        this.sx = 0;
      } catch (e) {
        this.queryError = String(e?.message ?? e);
      } finally {
        this.running = false;
        cx.notify();
      }
    });
  }

  key(e, cx) {
    if (e.keystroke === "cmd-enter") this.runQuery(cx);
    else if (e.keystroke === "cmd-l") this.sql.focus();
    else if (e.keystroke === "cmd-c" && this.sel) {
      const v = this.result.rows[this.sel.i]?.[this.sel.c];
      exec("sh", ["-c", 'printf %s "$1" | pbcopy', "copy", v === null || v === undefined ? "" : String(v)])
        .then(() => notify({ title: "Cell copied", timeout: 1200 })).catch(() => {});
    }
  }

  sidebar(t) {
    return v_flex().id("sql-tables").w(SIDE).h_full().flex_none().overflow_y_scrollbar().py(10).px(8).gap(1).border_r(1).border_color(t.border)
      .child(div().px(8).pb(6).text_size(11).text_color(t.dim).child("Tables"))
      .when(!this.tables.length, el => el.child(div().px(8).text_size(12.5).text_color(t.dim).child("No tables")))
      .children(this.tables.map(tb => {
        const on = !this.queryMode && this.table === tb.name;
        return h_flex().id(`tb-${tb.name}`).h(28).flex_none().px(8).gap(8).rounded(6).items_center().cursor_pointer()
          .text_size(12.5).text_color(on ? t.foreground : t.muted).when(on, el => el.bg(t.selected)).hover(s => s.bg(t.hover).text_color(t.foreground))
          .accessibility_label(`${tb.type === "view" ? "View" : "Table"} ${tb.name}`)
          .on_click((_e, cx) => cx.spawn(async cx => { await this.openTable(tb.name, cx); }))
          .child(svg(`mods/viewer/icons/${tb.type === "view" ? "outline" : "table"}.svg`).size(13).flex_none().text_color(t.dim))
          .child(div().flex_1().min_w(0).truncate().child(tb.name))
          .child(div().flex_none().text_size(11).text_color(t.dim).child(tb.count == null ? "" : tb.count.toLocaleString()));
      }));
  }

  grid(t, w, h) {
    const { cols, rows } = this.result, s = settings();
    const width = NUM + cols.length * COL, view = Math.max(0, w), maxX = Math.max(0, width - view);
    this.sx = Math.min(this.sx, maxX);
    const cell = (v, i, c) => {
      const on = this.sel?.i === i && this.sel?.c === c;
      const text = v === null ? "NULL" : typeof v === "object" ? JSON.stringify(v) : String(v);
      return div().w(COL).h_full().flex_none().px(10).flex().items_center()
        .when(on, el => el.border_1().border_color(t.accent))
        .text_color(v === null ? t.dim : t.foreground)
        .child(div().w_full().truncate().when(typeof v === "number", el => el.text_right()).child(text.slice(0, 300)));
    };
    const head = h_flex().h(HEAD).flex_none().bg(t.raised).border_b(1).border_color(t.border).text_color(t.muted)
      .child(div().w(NUM).flex_none())
      .children(cols.map(c => div().w(COL).h_full().flex_none().px(10).flex().items_center().child(div().truncate().child(c))));
    const zebra = `${t.foreground.slice(0, 7)}05`;
    const list = uniform_list("sql-rows", rows.length, i => String(i), range => {
      const out = [];
      for (let i = range.start; i < range.end; i++) out.push(h_flex().h(ROW).w(width).when(i % 2 === 1, el => el.bg(zebra)).when(this.sel?.i === i, el => el.bg(t.selected))
        .child(div().w(NUM).flex_none().pr(10).text_right().text_color(t.dim).child(String((this.queryMode ? 0 : this.offset) + i + 1)))
        .children(rows[i].map((v, c) => cell(v, i, c))));
      return out;
    }).h(Math.max(0, h - HEAD)).w(width).on_item_click((key, cx) => {
      const x = (this.press?.x ?? 0) + this.sx - NUM;
      this.sel = { i: Number(key), c: Math.max(0, Math.min(cols.length - 1, Math.floor(x / COL))) };
      cx.notify();
    });
    return div().id("sql-x").relative().flex_1().min_h(0).overflow_hidden().font_family(s.font_family).text_size(12)
      .on_mouse_down("left", e => { this.press = { x: (e.local_position?.x ?? 0) / (s.zoom || 1) }; })
      .on_scroll_wheel((e, cx) => {
        const dx = e.delta.x ?? 0;
        if (Math.abs(dx) > Math.abs(e.delta.y ?? 0) && maxX > 0) { this.sx = Math.max(0, Math.min(maxX, this.sx - dx)); cx.notify(); }
      })
      .child(v_flex().relative().left(-this.sx).w(width).h_full().child(head).child(list))
      .child(Scrollbar.vertical("sql-rows").absolute().top(HEAD).left(0).right(0).bottom(0))
      .when(!rows.length, el => el.child(div().absolute().top(HEAD + 24).left(0).right(0).text_center().text_size(12.5).text_color(t.dim)
        .child(this.queryError ? "" : "No rows")));
  }

  body(t) {
    if (this.error) return message(t, "Can't open this database", this.error);
    if (!this.tables) return message(t, "Loading…");
    const w = this.v.size.width - SIDE, h = this.v.size.height - 44 - (this.queryError ? 30 : 0);
    const bar = h_flex().h(44).flex_none().px(10).gap(8).items_center().border_b(1).border_color(t.border)
      .child(h_flex().id("sql-box").flex_1().h(28).px(10).gap(8).items_center().rounded(7).border_1().border_color(t.border).cursor_text()
        .accessibility_label("SQL query, read-only (⌘L)").on_click(() => this.sql.focus())
        .child(svg("mods/viewer/icons/database.svg").size(13).text_color(t.dim))
        .child(Input.new(this.sql).flex_1().h_full().font_family(settings().font_family).text_size(12.5).text_color(t.foreground)))
      .child(chip(t, "sql-run", this.running ? "Running…" : "Run", cx => this.runQuery(cx)));
    return h_flex().size_full()
      .child(this.sidebar(t))
      .child(v_flex().flex_1().min_w(0).h_full()
        .child(bar)
        .when(Boolean(this.queryError), el => el.child(div().h(30).flex_none().px(12).flex().items_center().text_size(12).text_color(t.blocked).truncate().child(this.queryError)))
        .child(this.result ? this.grid(t, w, h) : message(t, this.tables.length ? "Loading…" : "This database has no tables")));
  }

  status(t) {
    const left = [div().child("SQLite")];
    if (this.tables) left.push(div().child(`${this.tables.length} table${this.tables.length === 1 ? "" : "s"}`));
    if (this.bytes != null) left.push(div().child(fmtBytes(this.bytes)));
    left.push(div().child("Read-only"));
    const right = [];
    if (this.result && !this.queryMode && this.table) {
      const tb = this.tables.find(x => x.name === this.table), total = tb?.count ?? 0;
      const end = Math.min(total, this.offset + PAGE);
      left.push(div().child(total ? `Rows ${(this.offset + 1).toLocaleString()}–${end.toLocaleString()} of ${total.toLocaleString()}` : "0 rows"));
      if (total > PAGE) right.push(
        chip(t, "sql-prev", "Previous", cx => { if (this.offset > 0) { this.offset = Math.max(0, this.offset - PAGE); cx.spawn(async cx => this.page(cx)); } }),
        chip(t, "sql-next", "Next", cx => { if (end < total) { this.offset += PAGE; cx.spawn(async cx => this.page(cx)); } }),
        sep(t));
    } else if (this.queryMode) {
      left.push(div().child(`${this.result.rows.length.toLocaleString()}${this.truncatedQuery ? "+" : ""} result rows`));
      right.push(chip(t, "sql-back", "Back to table", cx => { if (this.table) cx.spawn(async cx => this.openTable(this.table, cx)); }), sep(t));
    }
    return { left, right };
  }
}
