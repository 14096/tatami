import type Gio from "gi://Gio";
import GLib from "gi://GLib";
import Meta from "gi://Meta";

import * as Main from "resource:///org/gnome/shell/ui/main.js";

import type { Direction } from "../layout/types.js";
import type { Key, Wm } from "../layout/wm.js";
import type { Keybindings } from "./keybindings.js";
import { center, keyFor, metrics, tilingArea } from "./screen.js";
import type { WindowRecord, Windows } from "./windows.js";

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
const RESIZE_COMMANDS: Record<string, [boolean, number]> = {
  "resize-shrink-width": [true, -1],
  "resize-grow-width": [true, 1],
  "resize-shrink-height": [false, -1],
  "resize-grow-height": [false, 1],
};

const monitorOf = (record: WindowRecord) => record.win.get_monitor();

export class Commands {
  constructor(
    private _settings: Gio.Settings,
    private _wm: Wm,
    private _windows: Windows,
    private _keybindings: Keybindings,
  ) {}

  run(name: string) {
    const record = this._windows.focused();
    const monitor =
      record?.win.get_monitor() ?? global.display.get_current_monitor();
    const key = keyFor(monitor);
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
    } else if (name in RESIZE_COMMANDS) {
      const [horizontal, sign] = RESIZE_COMMANDS[name];
      this._resize(
        record,
        horizontal,
        sign * this._settings.get_int("resize-step"),
      );
    } else {
      this._otherCommand(name, record, key);
    }
  }

  private _otherCommand(
    name: string,
    record: WindowRecord | undefined,
    key: Key,
  ) {
    switch (name) {
      case "terminal":
        this._openTerminal();
        break;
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
          if (floating !== null) this._windows.setFloating(record, floating);
          if (floating)
            center(record.win, tilingArea(this._settings, monitorOf(record)));
        }
        break;
      case "focus-parent":
        if (record) this._wm.focusParent(record.id);
        break;
      case "resize-mode":
        this._keybindings.enterResizeMode();
        break;
      case "resize-exit":
        this._keybindings.exitResizeMode();
        break;
    }
  }

  private _resize(
    record: WindowRecord | undefined,
    horizontal: boolean,
    delta: number,
  ) {
    if (!record) return;
    const { gap, bar } = metrics(this._settings);
    const handled = this._wm.resize(
      record.id,
      horizontal,
      delta,
      tilingArea(this._settings, monitorOf(record)),
      gap,
      bar,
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
        this._windows.activate(focus);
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

  private _openTerminal() {
    const terminal =
      this._settings.get_string("terminal-command").trim() ||
      TERMINALS.find((t) => GLib.find_program_in_path(t));
    if (!terminal) {
      Main.notifyError("Tatami", "No terminal found. Set one in the settings.");
      return;
    }
    try {
      GLib.spawn_command_line_async(terminal);
    } catch (error) {
      Main.notifyError(
        "Tatami could not open the terminal",
        (error as Error).message,
      );
    }
  }
}
