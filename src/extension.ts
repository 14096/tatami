import Gio from "gi://Gio";

import { Extension } from "resource:///org/gnome/shell/extensions/extension.js";
import * as Main from "resource:///org/gnome/shell/ui/main.js";
import * as QuickSettings from "resource:///org/gnome/shell/ui/quickSettings.js";

import { Wm } from "./layout/wm.js";
import { Tiler } from "./shell/tiler.js";

const ICON = "view-grid-symbolic";

function createToggle(extension: Extension, settings: Gio.Settings) {
  const toggle = new QuickSettings.QuickMenuToggle({
    title: "Tatami",
    iconName: ICON,
    toggleMode: true,
  });
  settings.bind(
    "tiling-enabled",
    toggle,
    "checked",
    Gio.SettingsBindFlags.DEFAULT,
  );
  toggle.menu.setHeader(ICON, "Tatami");
  toggle.menu.addAction("Settings", () => {
    Main.panel.closeQuickSettings();
    extension.openPreferences();
  });
  return toggle;
}

export default class TatamiExtension extends Extension {
  private _settings: Gio.Settings | null = null;
  private _indicator: QuickSettings.SystemIndicator | null = null;
  private _tiler: Tiler | null = null;
  // Kept across disable(), which GNOME calls whenever the screen locks.
  private _wm = new Wm();

  enable() {
    this._settings = this.getSettings();
    this._indicator = new QuickSettings.SystemIndicator();
    this._indicator.quickSettingsItems.push(createToggle(this, this._settings));
    Main.panel.statusArea.quickSettings!.addExternalIndicator(this._indicator);
    this._settings.connectObject(
      "changed::tiling-enabled",
      () => this._update(),
      this,
    );
    this._update();
  }

  disable() {
    this._settings?.disconnectObject(this);
    this._tiler?.disable();
    this._tiler = null;
    this._indicator?.quickSettingsItems.forEach((item) => item.destroy());
    this._indicator?.destroy();
    this._indicator = null;
    this._settings = null;
  }

  private _update() {
    const active = this._settings!.get_boolean("tiling-enabled");
    if (active && !this._tiler) {
      this._tiler = new Tiler(this, this._wm);
      this._tiler.enable();
    } else if (!active && this._tiler) {
      this._tiler.disable();
      this._tiler = null;
    }
  }
}
