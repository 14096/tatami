import Adw from "gi://Adw";
import Gio from "gi://Gio";
import Gtk from "gi://Gtk";

import { excludedAppsGroup } from "./excludedApps.js";

export function generalPage(settings: Gio.Settings) {
  const page = new Adw.PreferencesPage({
    title: "General",
    icon_name: "preferences-system-symbolic",
  });
  const group = (title: string) => {
    const g = new Adw.PreferencesGroup({ title });
    page.add(g);
    return g;
  };
  const add = (
    to: Adw.PreferencesGroup,
    row: Adw.PreferencesRow,
    key: string,
    property: string,
  ) => {
    settings.bind(key, row, property, Gio.SettingsBindFlags.DEFAULT);
    to.add(row);
  };
  const spin = (
    title: string,
    subtitle: string,
    lower: number,
    upper: number,
  ) =>
    new Adw.SpinRow({
      title,
      subtitle,
      adjustment: new Gtk.Adjustment({
        lower,
        upper,
        step_increment: 1,
        page_increment: 10,
      }),
    });

  const tiling = group("Tiling");
  add(
    tiling,
    new Adw.SwitchRow({ title: "Enable tiling" }),
    "tiling-enabled",
    "active",
  );
  add(
    tiling,
    new Adw.SwitchRow({
      title: "Focus wrapping",
      subtitle: "Focusing past the last window returns to the first",
    }),
    "focus-wrapping",
    "active",
  );

  add(
    tiling,
    new Adw.SwitchRow({
      title: "Focus on hover",
      subtitle: "Focus the window under the mouse pointer while tiling is on",
    }),
    "focus-on-hover",
    "active",
  );

  const appearance = group("Appearance");
  add(
    appearance,
    spin("Gap", "Pixels between windows", 0, 64),
    "inner-gap",
    "value",
  );
  add(
    appearance,
    spin("Tab height", "Title bars of tabbed and stacked layouts", 20, 64),
    "tab-bar-height",
    "value",
  );

  const behaviour = group("Behaviour");
  add(
    behaviour,
    spin("Workspaces", "Number of workspaces while tiling is on", 1, 36),
    "workspace-count",
    "value",
  );
  add(
    behaviour,
    spin("Resize step", "Pixels per key press in resize mode", 1, 200),
    "resize-step",
    "value",
  );
  const terminal = new Adw.EntryRow({
    title: "Terminal command (empty to detect)",
  });
  add(behaviour, terminal, "terminal-command", "text");
  page.add(excludedAppsGroup(settings));
  return page;
}
