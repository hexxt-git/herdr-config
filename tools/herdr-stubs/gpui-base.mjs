// Test stand-in for "gpui-base".
import { el } from "./el.mjs";

export const h_flex = () => el("h_flex");
export const v_flex = () => el("v_flex");
export const v_virtual_list = (id, count, sizes, key, render) => el("v_virtual_list", id, count, sizes, key, render);

function state({ value = "" } = {}) {
  let v = value;
  const handlers = {};
  return {
    value: () => v, set_value: x => { v = x; }, focus() {}, blur() {}, release: () => true,
    on(event, fn) { handlers[event] = fn; return true; }, emit(event, ...a) { handlers[event]?.(...a); },
    set_selected_range() {}, set_auto_grow() {}, selected_range: () => ({ start: 0, end: 0 }), set_soft_wrap() {}, set_tab_size() {}, replace() {},
  };
}
export const InputState = { new: state };
export const TextareaState = { new: state };
export const EditorState = { new: state };
export const Input = { new: s => el("Input", s) };
export const Textarea = { new: s => el("Textarea", s) };
export const Editor = { new: s => el("Editor", s) };
export const TextView = { html: (id, s) => el("TextView", id, s), markdown: (id, s) => el("TextView", id, s) };
export const Button = { new: (...a) => el("Button", ...a) };
export const Popup = { new: (...a) => el("Popup", ...a) };
export const Scrollbar = { vertical: id => el("Scrollbar", id), horizontal: id => el("Scrollbar", id), both: id => el("Scrollbar", id) };

function handle() {
  const h = { scrolled: [], scroll_to_item(i) { h.scrolled.push(i); }, scroll_to_bottom() {}, release: () => true, offset: () => ({ x: 0, y: 0 }) };
  return h;
}
export const ScrollHandle = { new: handle };
export const VirtualListScrollHandle = { new: handle };
