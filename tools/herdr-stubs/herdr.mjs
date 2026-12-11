// Test stand-in for "herdr". `state` holds what the app would report (settings, shared values, spaces, keys…)
// and records what a mod asked for (commands run, overlays opened, processes started); tests set and read it.
// `state.exec` decides what a process returns: (program, args, options) => { code, stdout, stderr }.
export const state = {
  settings: { dark: true, font_size: 13, font_family: "Mono", zoom: 1 },
  theme: {
    foreground: "#eeeeee", muted: "#999999", dim: "#666666", background: "#111111", raised: "#1a1a1a", popover: "#161616",
    hover: "#222222", selected: "#2a2a2a", border: "#333333", input: "#333333", accent: "#4488ff", solid: "#ffffff", solid_foreground: "#000000",
    ansi1: "#ff5555", ansi2: "#55ff55", ansi3: "#ffcc55", ansi4: "#5588ff", ansi5: "#cc77ff", ansi6: "#55cccc",
    blocked: "#ff7755", working: "#ffcc55", done: "#55ff55", canvas: "#0e0e0e", chrome: "#121212",
  },
  shared: {}, props: {}, spaces: [], panes: [], terminals: [], agents: [], keys: [], commands: [], layouts: [], themes: [],
  ran: [], opened: [], closed: [], notified: [], execs: [],
  exec: () => ({ code: 0, stdout: "", stderr: "" }),
};

export const settings = () => state.settings;
export const theme = () => state.theme;
export const shared = key => state.shared[key];
export const setShared = (key, value) => { state.shared[key] = value; };
export const props = () => state.props;
export const spaces = () => state.spaces;
export const panes = () => state.panes;
export const terminals = () => state.terminals;
export const agents = () => state.agents;
export const knownAgents = () => [];
export const keys = () => state.keys;
export const commands = () => state.commands;
export const layouts = () => state.layouts;
export const layout = () => null;
export const layoutOptions = () => [];
export const themes = () => state.themes;
export const fonts = () => [];
export const machines = () => [];
export const focused = () => null;
export const window = () => ({ active: true, platform: "macos" });
export const updates = () => ({});
export const telemetry = () => ({});
export const placement = () => null;
export const checking = () => false;
export const appHome = () => "/tmp/herdr-test-home";
export const home = () => "/tmp";
export const run = (name, args) => { state.ran.push([name, args]); };
export const openOverlay = spec => { state.opened.push(spec); return `overlay-${state.opened.length}`; };
export const closeOverlay = id => { state.closed.push(id); };
export const notify = n => { state.notified.push(n); };
export const exec = async (program, args = [], options = {}) => { state.execs.push([program, args, options]); return state.exec(program, args, options); };
export const hc = async args => exec("herdr-app", args);
export const readTextFile = async () => null;
export const writeTextFile = async () => true;
export const watchFolder = () => ({ cancel() {} });
export const nextCommand = () => new Promise(() => {});
export const pickFiles = async () => [];
export const playSound = () => {};
export const setAgentOrder = () => {};
