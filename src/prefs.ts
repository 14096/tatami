import type Adw from "gi://Adw";

import { ExtensionPreferences } from "resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js";

import { bindingsPage } from "./prefs/bindingsPage.js";
import { generalPage } from "./prefs/generalPage.js";

export default class TatamiPreferences extends ExtensionPreferences {
  override async fillPreferencesWindow(window: Adw.PreferencesWindow) {
    const settings = this.getSettings();
    window.add(generalPage(settings));
    window.add(bindingsPage(window, settings));
    window.set_default_size(700, 700);
  }
}
