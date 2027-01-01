import Adw from "gi://Adw";
import Gdk from "gi://Gdk";
import Gio from "gi://Gio";
import Gtk from "gi://Gtk";

import { ExtensionPreferences } from "resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js";

const DIRECTIONS = ["left", "down", "up", "right"];
const NUMBERS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

type Binding = [key: string, title: string];

const BINDING_GROUPS: [string, Binding[]][] = [
  [
    "Applications and windows",
    [
      ["terminal", "Open terminal"],
      ["launcher", "Open application launcher"],
    ],
  ],
  [
    "Focus",
    [
      ...DIRECTIONS.map((d): Binding => [`focus-${d}`, `Focus ${d}`]),
      ["focus-parent", "Focus parent container"],
    ],
  ],
  ["Move", DIRECTIONS.map((d): Binding => [`move-${d}`, `Move window ${d}`])],
  [
    "Layout",
    [
      ["split-horizontal", "Split horizontally"],
      ["split-vertical", "Split vertically"],
      ["layout-stacked", "Stacking layout"],
      ["layout-tabbed", "Tabbed layout"],
      ["layout-toggle-split", "Toggle split layout"],
      ["fullscreen", "Toggle fullscreen"],
      ["floating-toggle", "Toggle floating"],
    ],
  ],
  [
    "Workspaces",
    NUMBERS.map((n): Binding => [`workspace-${n}`, `Go to workspace ${n}`]),
  ],
  [
    "Send to workspace",
    NUMBERS.map((n): Binding => [
      `send-to-workspace-${n}`,
      `Send window to workspace ${n}`,
    ]),
  ],
  [
    "Resize mode",
    [
      ["resize-mode", "Enter resize mode"],
      ["resize-shrink-width", "Shrink width"],
      ["resize-grow-width", "Grow width"],
      ["resize-shrink-height", "Shrink height"],
      ["resize-grow-height", "Grow height"],
      ["resize-exit", "Leave resize mode"],
    ],
  ],
];

const inResizeMode = (key: string) =>
  key.startsWith("resize-") && key !== "resize-mode";

const schemaKey = (key: string) => `tatami-${key}`;

const canonical = (accelerator: string) => {
  const [, keyval, mods] = Gtk.accelerator_parse(accelerator);
  return Gtk.accelerator_name(keyval, mods ?? 0);
};

export default class TatamiPreferences extends ExtensionPreferences {
  override async fillPreferencesWindow(window: Adw.PreferencesWindow) {
    const settings = this.getSettings();
    window.add(this._commonPage(settings));
    window.add(this._bindingsPage(window, settings));
    window.set_default_size(700, 700);
  }

  private _commonPage(settings: Gio.Settings) {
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
    page.add(this._excludedGroup(settings));
    return page;
  }

  private _excludedGroup(settings: Gio.Settings) {
    const addButton = new Gtk.Button({
      label: "Add app",
      valign: Gtk.Align.CENTER,
    });
    const group = new Adw.PreferencesGroup({
      title: "Excluded apps",
      description: "Windows of these apps float instead of being tiled",
      header_suffix: addButton,
    });
    addButton.connect("clicked", () => this._chooseApp(group, settings));

    let rows: Adw.ActionRow[] = [];
    const update = () => {
      rows.forEach((row) => group.remove(row));
      const apps = Gio.AppInfo.get_all();
      rows = settings.get_strv("excluded-apps").map((id) => {
        const app = apps.find((a) => a.get_id() === id);
        const row = this._appRow(id, app);
        const remove = new Gtk.Button({
          icon_name: "user-trash-symbolic",
          tooltip_text: "Remove",
          valign: Gtk.Align.CENTER,
          css_classes: ["flat"],
        });
        remove.connect("clicked", () =>
          settings.set_strv(
            "excluded-apps",
            settings.get_strv("excluded-apps").filter((other) => other !== id),
          ),
        );
        row.add_suffix(remove);
        group.add(row);
        return row;
      });
    };
    const signal = settings.connect("changed::excluded-apps", update);
    group.connect("destroy", () => settings.disconnect(signal));
    update();
    return group;
  }

  private _appRow(id: string, app: Gio.AppInfo | undefined) {
    const row = new Adw.ActionRow({
      title: app?.get_display_name() ?? id,
      use_markup: false,
    });
    const icon = app?.get_icon();
    row.add_prefix(
      icon
        ? new Gtk.Image({ gicon: icon, pixel_size: 32 })
        : new Gtk.Image({
            icon_name: "application-x-executable-symbolic",
            pixel_size: 32,
          }),
    );
    return row;
  }

  private _chooseApp(parent: Gtk.Widget, settings: Gio.Settings) {
    const excluded = settings.get_strv("excluded-apps");
    const list = new Gtk.ListBox({
      selection_mode: Gtk.SelectionMode.NONE,
      valign: Gtk.Align.START,
      css_classes: ["boxed-list"],
      margin_top: 12,
      margin_bottom: 12,
      margin_start: 12,
      margin_end: 12,
    });
    const search = new Gtk.SearchEntry({
      placeholder_text: "Search apps",
      hexpand: true,
    });
    const header = new Adw.HeaderBar({ title_widget: search });
    const view = new Adw.ToolbarView({
      content: new Gtk.ScrolledWindow({
        child: list,
        hscrollbar_policy: Gtk.PolicyType.NEVER,
      }),
    });
    view.add_top_bar(header);
    const dialog = new Adw.Dialog({
      child: view,
      content_width: 420,
      content_height: 520,
    });

    Gio.AppInfo.get_all()
      .filter((app) => app.should_show() && !excluded.includes(app.get_id()!))
      .sort((a, b) => a.get_display_name().localeCompare(b.get_display_name()))
      .forEach((app) => {
        const id = app.get_id()!;
        const row = this._appRow(id, app);
        row.activatable = true;
        row.connect("activated", () => {
          settings.set_strv("excluded-apps", [
            ...settings.get_strv("excluded-apps"),
            id,
          ]);
          dialog.close();
        });
        list.append(row);
      });
    list.set_filter_func((row) =>
      (row as Adw.ActionRow).title
        .toLowerCase()
        .includes(search.text.toLowerCase()),
    );
    search.connect("search-changed", () => list.invalidate_filter());
    dialog.present(parent);
  }

  private _bindingsPage(window: Adw.PreferencesWindow, settings: Gio.Settings) {
    const page = new Adw.PreferencesPage({
      title: "Key Bindings",
      icon_name: "input-keyboard-symbolic",
    });
    const keys = BINDING_GROUPS.flatMap(([, rows]) => rows);

    const resetAll = new Gtk.Button({
      label: "Reset all",
      valign: Gtk.Align.CENTER,
    });
    resetAll.connect("clicked", () =>
      keys.forEach(([key]) => settings.reset(schemaKey(key))),
    );
    const intro = new Adw.PreferencesGroup({
      description:
        "Click an action to replace its shortcut, or + to add another.",
      header_suffix: resetAll,
    });
    page.add(intro);

    for (const [title, rows] of BINDING_GROUPS) {
      const group = new Adw.PreferencesGroup({ title });
      rows.forEach(([key, name]) =>
        group.add(this._bindingRow(window, settings, keys, key, name)),
      );
      page.add(group);
    }
    return page;
  }

  private _bindingRow(
    window: Adw.PreferencesWindow,
    settings: Gio.Settings,
    keys: Binding[],
    key: string,
    title: string,
  ) {
    const row = new Adw.ActionRow({ title, activatable: true });
    const shortcuts = new Gtk.Box({ spacing: 12 });
    row.add_suffix(shortcuts);

    const button = (icon: string, tooltip: string, handler: () => void) => {
      const b = new Gtk.Button({
        icon_name: icon,
        tooltip_text: tooltip,
        valign: Gtk.Align.CENTER,
        css_classes: ["flat"],
      });
      b.connect("clicked", handler);
      row.add_suffix(b);
    };
    const capture = (replace: boolean) =>
      this._capture(window, title, inResizeMode(key), (accel) => {
        for (const [other, name] of keys) {
          const values = settings.get_strv(schemaKey(other));
          const kept = values.filter((a) => canonical(a) !== accel);
          if (
            other !== key &&
            inResizeMode(other) === inResizeMode(key) &&
            kept.length < values.length
          ) {
            settings.set_strv(schemaKey(other), kept);
            window.add_toast(
              new Adw.Toast({ title: `Removed from “${name}”` }),
            );
          }
        }
        const kept = replace
          ? []
          : settings
              .get_strv(schemaKey(key))
              .filter((a) => canonical(a) !== accel);
        settings.set_strv(schemaKey(key), [...kept, accel]);
      });

    row.connect("activated", () => capture(true));
    button("list-add-symbolic", "Add shortcut", () => capture(false));
    button("edit-clear-symbolic", "Remove shortcuts", () =>
      settings.set_strv(schemaKey(key), []),
    );
    button("edit-undo-symbolic", "Restore default", () =>
      settings.reset(schemaKey(key)),
    );

    const update = () => {
      let child;
      while ((child = shortcuts.get_first_child())) shortcuts.remove(child);
      const values = settings.get_strv(schemaKey(key));
      for (const accelerator of values)
        shortcuts.append(
          new Gtk.ShortcutLabel({ accelerator, valign: Gtk.Align.CENTER }),
        );
      if (!values.length)
        shortcuts.append(
          new Gtk.Label({ label: "Disabled", css_classes: ["dim-label"] }),
        );
    };
    const id = settings.connect(`changed::${schemaKey(key)}`, update);
    window.connect("close-request", () => {
      settings.disconnect(id);
      return false;
    });
    update();
    return row;
  }

  private _capture(
    window: Adw.PreferencesWindow,
    title: string,
    bare: boolean,
    done: (accelerator: string) => void,
  ) {
    const dialog = new Adw.AlertDialog({
      heading: title,
      body: bare
        ? "Press the new key"
        : "Press the new shortcut, or Escape to cancel",
    });
    dialog.add_response("cancel", "Cancel");

    const controller = new Gtk.EventControllerKey({
      propagation_phase: Gtk.PropagationPhase.CAPTURE,
    });
    controller.connect("key-pressed", (_c, keyval, keycode, state) => {
      let mask = state & Gtk.accelerator_get_default_mod_mask();
      if (keyval === Gdk.KEY_Escape && !mask && !bare) {
        dialog.close();
        return Gdk.EVENT_STOP;
      }
      const [ok, base] = window.get_display().translate_key(keycode, 0, 0);
      const lower = Gdk.keyval_to_lower(ok ? base : keyval);
      const functionKey = lower >= Gdk.KEY_F1 && lower <= Gdk.KEY_F35;
      if (
        !Gtk.accelerator_valid(lower, mask) &&
        !(bare && lower === Gdk.KEY_Escape)
      )
        return Gdk.EVENT_STOP;
      if (!bare && !functionKey && !(mask & ~Gdk.ModifierType.SHIFT_MASK))
        return Gdk.EVENT_STOP;
      done(Gtk.accelerator_name(lower, mask));
      dialog.close();
      return Gdk.EVENT_STOP;
    });
    dialog.add_controller(controller);

    const surface = window.get_surface() as Gdk.Toplevel;
    surface.inhibit_system_shortcuts(null);
    dialog.connect("closed", () => surface.restore_system_shortcuts());
    dialog.present(window);
  }
}
