import type Gio from "gi://Gio";
import type GObject from "gi://GObject";
import GLib from "gi://GLib";
import Meta from "gi://Meta";
import Mtk from "gi://Mtk";

import type { Extension } from "resource:///org/gnome/shell/extensions/extension.js";
import * as Main from "resource:///org/gnome/shell/ui/main.js";

import type { Placement, Tab } from "../layout/types.js";
import type { Wm } from "../layout/wm.js";
import { Commands } from "./commands.js";
import { Keybindings } from "./keybindings.js";
import { keyFor, metrics, tilingArea } from "./screen.js";
import { SystemSettings } from "./systemSettings.js";
import { TabBar } from "./tabBar.js";
import { Windows } from "./windows.js";

export class Tiler {
  private _settings: Gio.Settings;
  private _system: SystemSettings;
  private _windows: Windows;
  private _tabBar: TabBar;
  private _keybindings: Keybindings;
  private _commands: Commands;
  private _signals: [GObject.Object, number][] = [];
  private _laterId = 0;

  constructor(
    extension: Extension,
    private _wm: Wm,
  ) {
    this._settings = extension.getSettings();
    this._system = new SystemSettings(this._settings);
    this._windows = new Windows(this._settings, _wm, () => this._queueLayout());
    this._tabBar = new TabBar(this._windows);
    this._keybindings = new Keybindings(
      this._settings,
      this._system,
      (command) => {
        this._commands.run(command);
        this._queueLayout();
      },
    );
    this._commands = new Commands(
      this._settings,
      _wm,
      this._windows,
      this._keybindings,
    );
  }

  enable() {
    this._system.restore();
    this._keybindings.enable();
    this._fixWorkspaces();
    this._applyFocusOnHover();

    const { display, workspaceManager } = global;
    this._connect(
      display,
      "window-created",
      (_d: Meta.Display, win: Meta.Window) => this._windows.watch(win),
    );
    this._connect(display, "notify::focus-window", () => this._onFocus());
    this._connect(display, "window-entered-monitor", () => this._queueLayout());
    this._connect(display, "in-fullscreen-changed", () => this._queueLayout());
    this._connect(display, "workareas-changed", () => this._queueLayout());
    this._connect(display, "restacked", () => this._tabBar.restack());
    this._connect(
      display,
      "grab-op-begin",
      (_d: Meta.Display, win: Meta.Window) => (this._windows.grabbed = win),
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

    this._windows.enable();
    this._onFocus();
  }

  disable() {
    if (this._laterId) global.compositor.get_laters().remove(this._laterId);
    this._laterId = 0;
    this._keybindings.disable();
    for (const [object, id] of this._signals) object.disconnect(id);
    this._signals = [];
    this._windows.disable();
    this._tabBar.destroy();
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
      this._windows.applyExclusions();
    } else if (["inner-gap", "tab-bar-height"].includes(key)) {
      this._queueLayout();
    } else {
      this._keybindings.onSettingChanged(key);
    }
  }

  private _onFocus() {
    const record = this._windows.focused();
    if (record) {
      this._windows.sync(record);
      this._wm.focus(record.id);
    }
    this._queueLayout();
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

  private _layout() {
    this._windows.syncAll();

    const { gap, bar } = metrics(this._settings);
    const tabs: Tab[] = [];
    for (
      let monitor = 0;
      monitor < global.display.get_n_monitors();
      monitor++
    ) {
      const reply = this._wm.arrange(
        keyFor(monitor),
        tilingArea(this._settings, monitor),
        gap,
        bar,
      );
      for (const placement of reply.windows) this._place(placement);
      if (!global.display.get_monitor_in_fullscreen(monitor))
        tabs.push(...reply.tabs);
    }
    this._tabBar.update(tabs);
  }

  private _place({ id, x, y, w, h }: Placement) {
    const win = this._windows.get(id)?.win;
    if (!win || win.fullscreen || win === this._windows.grabbed) return;
    if (win.is_maximized()) win.unmaximize();
    const old = win.get_frame_rect();
    if (old.x !== x || old.y !== y || old.width !== w || old.height !== h)
      win.move_resize_frame(false, x, y, w, h);
  }

  private _onGrabEnd(win: Meta.Window, op: Meta.GrabOp) {
    this._windows.grabbed = null;
    this._queueLayout();
    const record = win && this._windows.find(win);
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
    this._windows.sync(record);

    const monitor = win.get_monitor();
    const area = tilingArea(this._settings, monitor);
    const { gap, bar } = metrics(this._settings);
    const { windows } = this._wm.arrange(keyFor(monitor), area, gap, bar);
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
}
