import type Clutter from "gi://Clutter";
import type Gio from "gi://Gio";
import Meta from "gi://Meta";
import Shell from "gi://Shell";

import type { Id } from "../layout/types.js";
import type { Key, Wm } from "../layout/wm.js";
import { center, keyOfWindow, tilingArea } from "./screen.js";

export interface WindowRecord {
  id: Id;
  win: Meta.Window;
  floating: boolean;
  excluded: boolean;
  madeAbove: boolean;
  key: Key | null;
  signals: number[];
}

export class Windows {
  grabbed: Meta.Window | null = null;

  private _records = new Map<Id, WindowRecord>();
  private _pending = new Map<Meta.Window, () => void>();

  constructor(
    private _settings: Gio.Settings,
    private _wm: Wm,
    private _changed: () => void,
  ) {}

  enable() {
    const { display } = global;
    const all = display.list_all_windows();
    // The layout outlives disable(), but its windows may not.
    this._wm.retain(new Set(all.map((w) => w.get_stable_sequence())));
    for (const win of display.sort_windows_by_stacking(all)) this.watch(win);
  }

  disable() {
    for (const stopWaiting of [...this._pending.values()]) stopWaiting();
    for (const record of this._records.values()) {
      record.signals.forEach((id) => record.win.disconnect(id));
      if (record.madeAbove) record.win.unmake_above();
    }
    this._records.clear();
    this.grabbed = null;
  }

  get(id: Id) {
    return this._records.get(id);
  }

  find(win: Meta.Window) {
    return this._records.get(win.get_stable_sequence());
  }

  focused() {
    const win = global.display.focus_window;
    return win ? this.find(win) : undefined;
  }

  activate(id: Id) {
    this.get(id)?.win.activate(global.get_current_time());
  }

  watch(win: Meta.Window) {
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

  sync(record: WindowRecord) {
    if (record.win === this.grabbed) return;
    const key = keyOfWindow(record.win);
    if (key === null) {
      record.key = null;
      this._wm.detach(record.id);
      return;
    }
    if (key !== record.key) {
      record.key = key;
      const monitor = record.win.get_monitor();
      const area = global.display.get_monitor_geometry(monitor);
      this._wm.add(key, record.id, record.floating, area.height > area.width);
    }
    this._wm.setHidden(record.id, record.win.minimized);
  }

  syncAll() {
    for (const record of this._records.values()) this.sync(record);
  }

  setFloating(record: WindowRecord, floating: boolean) {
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

  applyExclusions() {
    for (const record of this._records.values()) {
      const excluded = this._isExcluded(record.win);
      if (excluded === record.excluded) continue;
      record.excluded = excluded;
      const above = record.win.above && !record.madeAbove;
      const floating = excluded || this._floatsByNature(record.win, above);
      if (floating === record.floating) continue;
      if (record.key !== null) this._wm.toggleFloating(record.id);
      this.setFloating(record, floating);
      if (floating) {
        const monitor = record.win.get_monitor();
        center(record.win, tilingArea(this._settings, monitor));
      }
    }
    this._changed();
  }

  private _manage(win: Meta.Window) {
    const id = win.get_stable_sequence();
    if (this._records.has(id)) return;

    const excluded = this._isExcluded(win);
    const key = this._wm.keyOf(id);
    const floating =
      excluded ||
      (key === null
        ? this._floatsByNature(win, win.above)
        : this._wm.isFloating(id));
    if (key !== null && floating !== this._wm.isFloating(id))
      this._wm.toggleFloating(id);

    const record: WindowRecord = {
      id,
      win,
      floating: false,
      excluded,
      madeAbove: false,
      key,
      signals: [],
    };
    record.signals = [
      win.connect("unmanaged", () => this._forget(record)),
      win.connect("workspace-changed", () => this._changed()),
      win.connect("notify::minimized", () => this._changed()),
      win.connect("notify::title", () => this._changed()),
      win.connect("size-changed", () => this._changed()),
    ];
    this._records.set(id, record);
    this.setFloating(record, floating);
    this.sync(record);
    this._changed();
  }

  private _forget(record: WindowRecord) {
    record.signals.forEach((id) => record.win.disconnect(id));
    this._records.delete(record.id);
    this._wm.remove(record.id);
    this._changed();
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
}
