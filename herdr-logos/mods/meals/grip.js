import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { shared, setShared } from "herdr";

// A drag grip drawn over the top centre of a side panel: dots that appear when the pointer is near. Press it and
// release over another panel to swap their places; the tab row takes the request from shared "panel.swap".
// The panel under the pointer works out for itself that it is the drop target from the window-wide mouse events
// (a release is not delivered to a different panel's view). `host` is the panel's view; its root must be `.relative()`.
const inside = (point, bounds) =>
  Boolean(point && bounds && point.x >= 0 && point.y >= 0 && point.x <= bounds.width && point.y <= bounds.height);

export function panelGrip(host, id, t) {
  const drag = shared("panel.drag");
  const source = drag === id;
  const target = Boolean(drag) && !source;
  const hot = Boolean(host.gripHot);
  const over = target && Boolean(host.dropHot);
  const dot = () => div().size(3).rounded(2).bg(source ? t.accent : t.muted);
  const row = () => h_flex().gap(3).child(dot()).child(dot()).child(dot());
  return div().id(`panel-drag-${id}`).absolute().inset_0()
    .on_window_mouse_move((e, cx) => {
      const now = Boolean(shared("panel.drag")) && inside(e.local_position, e.bounds);
      if (now === Boolean(host.dropHot)) return;
      host.dropHot = now;
      cx.notify();
    })
    .on_window_mouse_up("left", (e, cx) => {
      const from = shared("panel.drag");
      if (!from) return;
      const here = e.local_position && e.bounds ? inside(e.local_position, e.bounds) : Boolean(host.dropHot);
      host.dropHot = false;
      if (here && from !== id) setShared("panel.swap", { a: from, b: id, n: Date.now() });
      cx.timer.after(120, () => {
        if (shared("panel.drag")) setShared("panel.drag", null);
      });
    })
    .when(over, (el) => el.child(
      div().absolute().inset_0().rounded(11).border_1().border_color(t.accent).bg(`${t.accent}26`)))
    .child(
      h_flex().absolute().top(0).left(0).right(0).h(16).justify_center()
        .child(
          h_flex().id(`grip-${id}`).w(40).h(16).items_center().justify_center().cursor_pointer()
            .on_hover((hovered, cx) => {
              host.gripHot = hovered;
              cx.notify();
            })
            .on_mouse_down("left", (_e, cx) => {
              cx.stop_propagation();
              setShared("panel.drag", id);
            })
            .child(v_flex().gap(3).opacity(hot || source ? 1 : target ? 0 : 0).child(row()).child(row())),
        ),
    );
}
