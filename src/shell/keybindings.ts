import type Gio from "gi://Gio";
import GLib from "gi://GLib";
import Meta from "gi://Meta";
import Shell from "gi://Shell";

import * as Main from "resource:///org/gnome/shell/ui/main.js";

import type { SystemSettings } from "./systemSettings.js";

const PREFIX = "tatami-";
const RESIZE_MODE = [
  "resize-shrink-width",
  "resize-grow-width",
  "resize-shrink-height",
  "resize-grow-height",
  "resize-exit",
].map((name) => PREFIX + name);

export class Keybindings {
  private _bindings = new Set<string>();
  private _resizeBindings = new Set<string>();
  private _rebindId = 0;

  constructor(
    private _settings: Gio.Settings,
    private _system: SystemSettings,
    private _run: (command: string) => void,
  ) {}

  enable() {
    const keys = this._keys().filter((k) => !RESIZE_MODE.includes(k));
    this._system.takeShortcuts(keys.flatMap((k) => this._settings.get_strv(k)));
    this._add(keys, this._bindings);
  }

  disable() {
    if (this._rebindId) GLib.source_remove(this._rebindId);
    this._rebindId = 0;
    this._remove();
  }

  onSettingChanged(key: string) {
    if (!this._keys().includes(key)) return;
    this._rebindId ||= GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
      this._rebindId = 0;
      this._remove();
      this.enable();
      return GLib.SOURCE_REMOVE;
    });
  }

  enterResizeMode() {
    this._add(RESIZE_MODE, this._resizeBindings);
    Main.osdWindowManager.showAll(null, "resize mode", null, null);
  }

  exitResizeMode() {
    for (const name of this._resizeBindings) Main.wm.removeKeybinding(name);
    this._resizeBindings.clear();
  }

  private _keys() {
    return this._settings.settings_schema
      .list_keys()
      .filter((k) => k.startsWith(PREFIX));
  }

  private _remove() {
    this.exitResizeMode();
    for (const name of this._bindings) Main.wm.removeKeybinding(name);
    this._bindings.clear();
  }

  private _add(names: string[], set: Set<string>) {
    for (const name of names) {
      const action = Main.wm.addKeybinding(
        name,
        this._settings,
        Meta.KeyBindingFlags.NONE,
        Shell.ActionMode.NORMAL,
        () => this._run(name.slice(PREFIX.length)),
      );
      if (action === Meta.KeyBindingAction.NONE)
        console.warn(`tatami: could not bind ${name}`);
      else set.add(name);
    }
  }
}
