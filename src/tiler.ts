import type Clutter from "gi://Clutter";
import type Gio from "gi://Gio";
import type GObject from "gi://GObject";
import GLib from "gi://GLib";
import Meta from "gi://Meta";
import Mtk from "gi://Mtk";
import Shell from "gi://Shell";
import St from "gi://St";

import type { Extension } from "resource:///org/gnome/shell/extensions/extension.js";
import * as Main from "resource:///org/gnome/shell/ui/main.js";

import { SystemSettings } from "./systemSettings.js";
import type { Direction, Id, Placement, Rect, Tab } from "./tree.js";
import { Wm, type Key } from "./wm.js";

const PREFIX = "tatami-";
const DIRECTIONS = ["left", "right", "up", "down"];
const TERMINALS = [
  "xdg-terminal-exec",
  "ptyxis",
  "kgx",
  "gnome-terminal",
  "foot",
  "alacritty",
  "kitty",
];

interface WindowRecord {
  id: Id;
  win: Meta.Window;
  floating: boolean;
  excluded: boolean;
  madeAbove: boolean;
  key: Key | null;
  signals: number[];
}

const RESIZE_KEYS: Record<string, [boolean, number]> = {
  "resize-shrink-width": [true, -1],
  "resize-grow-width": [true, 1],
  "resize-shrink-height": [false, -1],
  "resize-grow-height": [false, 1],
};

export class Tiler {
  private _settings: Gio.Settings;
  private _wm = new Wm();
  private _system: SystemSettings;
  private _windows = new Map<Id, WindowRecord>();
  private _pending = new Map<Meta.Window, () => void>();
  private _bindings = new Set<string>();
  private _resizeBindings = new Set<string>();
  private _signals: [GObject.Object, number][] = [];
  private _tabs: { id: Id; button: St.Button; active: boolean }[] = [];
  private _grabbed: Meta.Window | null = null;
  private _laterId = 0;
  private _rebindId = 0;

  constructor(extension: Extension) {
    this._settings = extension.getSettings();
    this._system = new SystemSettings(this._settings);
  }

  enable() {
    this._system.restore();
    this._bindShortcuts();
    this._fixWorkspaces();
    this._applyFocusOnHover();

    const { display, workspaceManager } = global;
    this._connect(
      display,
      "window-created",
      (_d: Meta.Display, win: Meta.Window) => this._watch(win),
    );
    this._connect(display, "notify::focus-window", () => this._onFocus());
    this._connect(display, "window-entered-monitor", () => this._queueLayout());
    this._connect(display, "in-fullscreen-changed", () => this._queueLayout());
    this._connect(display, "workareas-changed", () => this._queueLayout());
    this._connect(display, "restacked", () => this._stackTabs());
    this._connect(
      display,
      "grab-op-begin",
      (_d: Meta.Display, win: Meta.Window) => (this._grabbed = win),
    );
    this._connect(
      display,
      "grab-op-end",
      (_d: Meta.Display, win: Meta.Window, op: Meta.GrabOp) =>
        this._onGrabEnd(win, op),
    );
    this._connect(workspaceManager, "active-workspace-changed", () =>
      this._queueLayout(),
    );
    this._connect(Main.layoutManager, "monitors-changed", () =>
      this._queueLayout(),
    );
    this._connect(this._settings, "changed", (_s: Gio.Settings, key: string) =>
      this._onSettingChanged(key),
    );

    for (const win of display.sort_windows_by_stacking(
      display.list_all_windows(),
    ))
      this._watch(win);
    this._onFocus();
  }

  private _shortcutKeys() {
    return this._settings.settings_schema
      .list_keys()
      .filter((k) => k.startsWith(PREFIX));
  }

  private _strippedName(key: string) {
    return key.slice(PREFIX.length);
  }

  private _bindShortcuts() {
    const keys = this._shortcutKeys().filter((k) => {
      const name = this._strippedName(k);
      return !(name in RESIZE_KEYS) && name !== "resize-exit";
    });
    this._system.takeShortcuts(keys.flatMap((k) => this._settings.get_strv(k)));
    this._addBindings(keys);
  }

  private _unbindShortcuts() {
    this._exitResizeMode();
    for (const name of this._bindings) Main.wm.removeKeybinding(name);
    this._bindings.clear();
  }

  private _fixWorkspaces() {
    this._system.fixWorkspaces(this._settings.get_int("workspace-count"));
  }

  private _applyFocusOnHover() {
    this._system.focusOnHover(this._settings.get_boolean("focus-on-hover"));
  }

  private _onSettingChanged(key: string) {
    if (key === "workspace-count") {
      this._fixWorkspaces();
      this._queueLayout();
    } else if (key === "focus-on-hover") {
      this._applyFocusOnHover();
    } else if (key === "excluded-apps") {
      this._applyExclusions();
    } else if (["inner-gap", "tab-bar-height"].includes(key)) {
      this._queueLayout();
    } else if (this._shortcutKeys().includes(key)) {
      this._rebindId ||= GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
        this._rebindId = 0;
        this._unbindShortcuts();
        this._bindShortcuts();
        return GLib.SOURCE_REMOVE;
      });
    }
  }

  private _barHeight() {
    return (
      this._settings.get_int("tab-bar-height") *
      St.ThemeContext.get_for_stage(global.stage).scale_factor
    );
  }

  disable() {
    if (this._laterId) global.compositor.get_laters().remove(this._laterId);
    this._laterId = 0;
    if (this._rebindId) GLib.source_remove(this._rebindId);
    this._rebindId = 0;
    this._unbindShortcuts();
    for (const [object, id] of this._signals) object.disconnect(id);
    this._signals = [];
    for (const stopWaiting of [...this._pending.values()]) stopWaiting();
    for (const record of this._windows.values()) {
      record.signals.forEach((id) => record.win.disconnect(id));
      if (record.madeAbove) record.win.unmake_above();
    }
    this._windows.clear();
    this._grabbed = null;
    this._destroyTabs();
    this._system.restore();
  }

  private _connect(
    object: GObject.Object,
    signal: string,
    handler: (...args: never[]) => unknown,
  ) {
    this._signals.push([
      object,
      object.connect(
        signal as keyof GObject.Object.SignalSignatures,
        handler as () => void,
      ),
    ]);
  }

  private _watch(win: Meta.Window) {
    if (
      ![
        Meta.WindowType.NORMAL,
        Meta.WindowType.DIALOG,
        Meta.WindowType.MODAL_DIALOG,
      ].includes(win.window_type) ||
      win.is_override_redirect() ||
      win.skip_taskbar
    )
      return;

    const actor = win.get_compositor_private<Meta.WindowActor>();
    if (!actor) return;
    if (win.get_frame_rect().width > 0) {
      this._manage(win);
      return;
    }
    const signals: [Clutter.Actor | Meta.Window, number][] = [];
    const stopWaiting = () => {
      signals.forEach(([object, id]) => object.disconnect(id));
      this._pending.delete(win);
    };
    signals.push([
      actor,
      actor.connect("first-frame", () => {
        stopWaiting();
        this._manage(win);
      }),
    ]);
    signals.push([win, win.connect("unmanaged", stopWaiting)]);
    this._pending.set(win, stopWaiting);
  }

  private _manage(win: Meta.Window) {
    const id = win.get_stable_sequence();
    if (this._windows.has(id)) return;

    const excluded = this._isExcluded(win);
    const floating = excluded || this._floatsByNature(win, win.above);
    const record: WindowRecord = {
      id,
      win,
      floating: false,
      excluded,
      madeAbove: false,
      key: null,
      signals: [],
    };
    record.signals = [
      win.connect("unmanaged", () => this._forget(record)),
      win.connect("workspace-changed", () => this._queueLayout()),
      win.connect("notify::minimized", () => this._queueLayout()),
      win.connect("notify::title", () => this._queueLayout()),
      win.connect("size-changed", () => this._queueLayout()),
    ];
    this._windows.set(id, record);
    this._setFloating(record, floating);
    this._sync(record);
    this._queueLayout();
  }

  private _isExcluded(win: Meta.Window) {
    const app = Shell.WindowTracker.get_default().get_window_app(win);
    return (
      app !== null &&
      this._settings.get_strv("excluded-apps").includes(app.get_id())
    );
  }

  private _floatsByNature(win: Meta.Window, above: boolean) {
    const fixedSize =
      !win.is_maximized() && !win.fullscreen && !win.allows_resize();
    return (
      win.window_type !== Meta.WindowType.NORMAL ||
      win.get_transient_for() !== null ||
      fixedSize ||
      above
    );
  }

  private _applyExclusions() {
    for (const record of this._windows.values()) {
      const excluded = this._isExcluded(record.win);
      if (excluded === record.excluded) continue;
      record.excluded = excluded;
      const above = record.win.above && !record.madeAbove;
      const floating = excluded || this._floatsByNature(record.win, above);
      if (floating === record.floating) continue;
      if (record.key !== null) this._wm.toggleFloating(record.id);
      this._setFloating(record, floating);
      if (floating) this._center(record.win);
    }
    this._queueLayout();
  }

  private _forget(record: WindowRecord) {
    record.signals.forEach((id) => record.win.disconnect(id));
    this._windows.delete(record.id);
    this._wm.remove(record.id);
    this._queueLayout();
  }

  private _setFloating(record: WindowRecord, floating: boolean) {
    if (floating === record.floating) return;
    record.floating = floating;
    if (floating) {
      record.madeAbove = !record.win.above;
      record.win.make_above();
    } else {
      record.madeAbove = false;
      record.win.unmake_above();
    }
  }

  private _keyFor(monitor: number): Key {
    const onlyPrimary = Meta.prefs_get_workspaces_only_on_primary();
    if (onlyPrimary && monitor !== global.display.get_primary_monitor())
      return `all:${monitor}`;
    return `${global.workspaceManager.get_active_workspace_index()}:${monitor}`;
  }

  private _desiredKey(win: Meta.Window): Key | null {
    const monitor = win.get_monitor();
    if (win.minimized || monitor < 0) return null;
    if (!win.is_on_all_workspaces())
      return `${win.get_workspace().index()}:${monitor}`;
    return this._keyFor(monitor).startsWith("all:") ? `all:${monitor}` : null;
  }

  private _sync(record: WindowRecord) {
    if (record.win === this._grabbed) return;
    const key = this._desiredKey(record.win);
    if (key === record.key) return;
    record.key = key;
    if (key === null) {
      this._wm.detach(record.id);
      return;
    }
    const area = global.display.get_monitor_geometry(record.win.get_monitor());
    this._wm.add(key, record.id, record.floating, area.height > area.width);
  }

  private _focused() {
    const win = global.display.focus_window;
    return win ? this._windows.get(win.get_stable_sequence()) : undefined;
  }

  private _onFocus() {
    const record = this._focused();
    if (record) {
      this._sync(record);
      this._wm.focus(record.id);
    }
    this._queueLayout();
  }

  private _activate(id: Id) {
    this._windows.get(id)?.win.activate(global.get_current_time());
  }

  private _queueLayout() {
    this._laterId ||= global.compositor
      .get_laters()
      .add(Meta.LaterType.BEFORE_REDRAW, () => {
        this._laterId = 0;
        this._layout();
        return GLib.SOURCE_REMOVE;
      });
  }

  private _area(monitor: number): Rect {
    const gap = this._settings.get_int("inner-gap");
    const work = global.workspaceManager
      .get_active_workspace()
      .get_work_area_for_monitor(monitor);
    return {
      x: work.x + gap,
      y: work.y + gap,
      w: work.width - 2 * gap,
      h: work.height - 2 * gap,
    };
  }

  private _layout() {
    for (const record of this._windows.values()) this._sync(record);

    this._destroyTabs();
    const gap = this._settings.get_int("inner-gap");
    const bar = this._barHeight();
    for (
      let monitor = 0;
      monitor < global.display.get_n_monitors();
      monitor++
    ) {
      const reply = this._wm.arrange(
        this._keyFor(monitor),
        this._area(monitor),
        gap,
        bar,
      );
      const fullscreen = global.display.get_monitor_in_fullscreen(monitor);
      for (const placement of reply.windows) this._place(placement);
      if (!fullscreen) reply.tabs.forEach((tab) => this._addTab(tab));
    }
    this._stackTabs();
  }

  private _place({ id, x, y, w, h }: Placement) {
    const win = this._windows.get(id)?.win;
    if (!win || win.fullscreen || win === this._grabbed) return;
    if (win.is_maximized()) win.unmaximize();
    const old = win.get_frame_rect();
    if (old.x !== x || old.y !== y || old.width !== w || old.height !== h)
      win.move_resize_frame(false, x, y, w, h);
  }

  private _addTab({ id, x, y, w, h, active }: Tab) {
    const record = this._windows.get(id);
    if (!record) return;
    const button = new St.Button({
      style_class: active ? "tatami-tab tatami-tab-active" : "tatami-tab",
      label: record.win.title ?? "",
      reactive: true,
      x,
      y,
      width: w,
      height: h,
    });
    button.connect("clicked", () => this._activate(id));
    global.window_group.add_child(button);
    this._tabs.push({ id, button, active });
    if (active) record.win.raise();
  }

  private _stackTabs() {
    const shown = this._tabs
      .filter((t) => t.active)
      .map((t) =>
        this._windows.get(t.id)?.win.get_compositor_private<Meta.WindowActor>(),
      );
    const top = global.window_group
      .get_children()
      .findLast((c) => shown.includes(c as Meta.WindowActor));
    if (top)
      this._tabs.forEach((t) =>
        global.window_group.set_child_above_sibling(t.button, top),
      );
  }

  private _destroyTabs() {
    this._tabs.forEach((t) => t.button.destroy());
    this._tabs = [];
  }

  private _onGrabEnd(win: Meta.Window, op: Meta.GrabOp) {
    this._grabbed = null;
    this._queueLayout();
    const record = win && this._windows.get(win.get_stable_sequence());
    if (!record || record.floating) return;

    const moved = [
      Meta.GrabOp.MOVING,
      Meta.GrabOp.MOVING_UNCONSTRAINED,
      Meta.GrabOp.KEYBOARD_MOVING,
    ].includes(op);
    const [px, py] = global.get_pointer();
    if (moved) {
      const under = global.display.get_monitor_index_for_rect(
        new Mtk.Rectangle({ x: px, y: py, width: 1, height: 1 }),
      );
      if (under >= 0 && under !== win.get_monitor()) win.move_to_monitor(under);
    }
    this._sync(record);

    const monitor = win.get_monitor();
    const area = this._area(monitor);
    const gap = this._settings.get_int("inner-gap");
    const bar = this._barHeight();
    const { windows } = this._wm.arrange(this._keyFor(monitor), area, gap, bar);
    const slot = windows.find((p) => p.id === record.id);
    if (!slot) return;

    if (moved) {
      const target = windows.find(
        (p) =>
          p.visible &&
          p.id !== record.id &&
          px >= p.x &&
          px < p.x + p.w &&
          py >= p.y &&
          py < p.y + p.h,
      );
      if (target) this._wm.swap(record.id, target.id);
    } else {
      const frame = win.get_frame_rect();
      if (frame.width !== slot.w)
        this._wm.resize(record.id, true, frame.width - slot.w, area, gap, bar);
      if (frame.height !== slot.h)
        this._wm.resize(
          record.id,
          false,
          frame.height - slot.h,
          area,
          gap,
          bar,
        );
    }
  }

  private _addBindings(names: string[], set = this._bindings) {
    for (const name of names) {
      const action = Main.wm.addKeybinding(
        name,
        this._settings,
        Meta.KeyBindingFlags.NONE,
        Shell.ActionMode.NORMAL,
        () => this._command(name),
      );
      if (action === Meta.KeyBindingAction.NONE)
        console.warn(`tatami: could not bind ${name}`);
      else set.add(name);
    }
  }

  private _enterResizeMode() {
    this._addBindings(
      [...Object.keys(RESIZE_KEYS), "resize-exit"].map((n) => PREFIX + n),
      this._resizeBindings,
    );
    Main.osdWindowManager.showAll(null, "resize mode", null, null);
  }

  private _exitResizeMode() {
    for (const name of this._resizeBindings) Main.wm.removeKeybinding(name);
    this._resizeBindings.clear();
  }

  private _command(binding: string) {
    const name = binding.slice(PREFIX.length);
    const record = this._focused();
    const monitor =
      record?.win.get_monitor() ?? global.display.get_current_monitor();
    const key = this._keyFor(monitor);
    const [, verb, target] =
      name.match(/^(focus|move|workspace|send-to-workspace)-(\w+)$/) ?? [];

    if (DIRECTIONS.includes(target)) {
      if (verb === "focus")
        this._focusDirection(record, monitor, target as Direction);
      else if (record)
        this._moveDirection(record, monitor, target as Direction);
    } else if (name.startsWith("workspace-")) {
      global.workspaceManager
        .get_workspace_by_index(Number(target) - 1)
        ?.activate(global.get_current_time());
    } else if (name.startsWith("send-to-workspace-")) {
      record?.win.change_workspace_by_index(
        Number(name.split("-").at(-1)) - 1,
        false,
      );
    } else if (name in RESIZE_KEYS) {
      const [horizontal, sign] = RESIZE_KEYS[name];
      this._resize(
        record,
        horizontal,
        sign * this._settings.get_int("resize-step"),
      );
    } else {
      this._otherCommand(name, record, key);
    }
    this._queueLayout();
  }

  private _otherCommand(
    name: string,
    record: WindowRecord | undefined,
    key: Key,
  ) {
    switch (name) {
      case "terminal": {
        const terminal =
          this._settings.get_string("terminal-command").trim() ||
          TERMINALS.find((t) => GLib.find_program_in_path(t));
        if (terminal) GLib.spawn_command_line_async(terminal);
        break;
      }
      case "launcher":
        Main.overview.showApps();
        break;
      case "split-horizontal":
        this._wm.split(key, "splith");
        break;
      case "split-vertical":
        this._wm.split(key, "splitv");
        break;
      case "layout-stacked":
        this._wm.setLayout(key, "stacked");
        break;
      case "layout-tabbed":
        this._wm.setLayout(key, "tabbed");
        break;
      case "layout-toggle-split":
        this._wm.toggleSplit(key);
        break;
      case "fullscreen":
        if (record?.win.fullscreen) record.win.unmake_fullscreen();
        else record?.win.make_fullscreen();
        break;
      case "floating-toggle":
        if (record) {
          const floating = this._wm.toggleFloating(record.id);
          if (floating !== null) this._setFloating(record, floating);
          if (floating) this._center(record.win);
        }
        break;
      case "focus-parent":
        if (record) this._wm.focusParent(record.id);
        break;
      case "resize-mode":
        this._enterResizeMode();
        break;
      case "resize-exit":
        this._exitResizeMode();
        break;
    }
  }

  private _center(win: Meta.Window) {
    const area = this._area(win.get_monitor());
    const [w, h] = [Math.round(area.w * 0.6), Math.round(area.h * 0.7)];
    if (win.is_maximized()) win.unmaximize();
    win.move_resize_frame(
      false,
      area.x + Math.round((area.w - w) / 2),
      area.y + Math.round((area.h - h) / 2),
      w,
      h,
    );
  }

  private _resize(
    record: WindowRecord | undefined,
    horizontal: boolean,
    delta: number,
  ) {
    if (!record) return;
    const handled = this._wm.resize(
      record.id,
      horizontal,
      delta,
      this._area(record.win.get_monitor()),
      this._settings.get_int("inner-gap"),
      this._barHeight(),
    );
    if (!handled) {
      const { x, y, width, height } = record.win.get_frame_rect();
      record.win.move_resize_frame(
        false,
        x,
        y,
        width + (horizontal ? delta : 0),
        height + (horizontal ? 0 : delta),
      );
    }
  }

  private _neighbourMonitor(monitor: number, dir: Direction) {
    const direction = dir.toUpperCase() as Uppercase<Direction>;
    return global.display.get_monitor_neighbor_index(
      monitor,
      Meta.DisplayDirection[direction],
    );
  }

  private _focusMonitor(monitor: number) {
    const workspace = global.workspaceManager.get_active_workspace();
    const win = global.display
      .sort_windows_by_stacking(workspace.list_windows())
      .findLast((w) => w.get_monitor() === monitor && !w.minimized);
    win?.activate(global.get_current_time());
  }

  private _focusDirection(
    record: WindowRecord | undefined,
    monitor: number,
    dir: Direction,
  ) {
    const next = this._neighbourMonitor(monitor, dir);
    const wrap = next < 0 && this._settings.get_boolean("focus-wrapping");
    if (record) {
      const focus = this._wm.focusDir(record.id, dir, wrap);
      if (focus !== null) {
        this._activate(focus);
        return;
      }
    }
    if (next >= 0) this._focusMonitor(next);
  }

  private _moveDirection(
    record: WindowRecord,
    monitor: number,
    dir: Direction,
  ) {
    if (record.floating) {
      const { x, y } = record.win.get_frame_rect();
      const [dx, dy] = {
        left: [-10, 0],
        right: [10, 0],
        up: [0, -10],
        down: [0, 10],
      }[dir];
      record.win.move_frame(false, x + dx, y + dy);
      return;
    }
    if (this._wm.moveDir(record.id, dir)) return;
    const next = this._neighbourMonitor(monitor, dir);
    if (next >= 0) record.win.move_to_monitor(next);
  }
}
