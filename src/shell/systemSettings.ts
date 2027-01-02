import Gio from "gi://Gio";
import GLib from "gi://GLib";

const KEYBINDING_SCHEMAS = [
  "org.gnome.desktop.wm.keybindings",
  "org.gnome.shell.keybindings",
  "org.gnome.mutter.keybindings",
  "org.gnome.mutter.wayland.keybindings",
  "org.gnome.settings-daemon.plugins.media-keys",
];

type Saved = [schemaId: string, key: string, userValue: string | null];

const normalize = (accel: string) => {
  const modifiers = (accel.match(/<[^>]+>/g) ?? [])
    .map((m) =>
      m
        .toLowerCase()
        .replace("<primary>", "<control>")
        .replace("<ctrl>", "<control>"),
    )
    .sort();
  return modifiers.join("") + accel.replace(/<[^>]+>/g, "").toLowerCase();
};

const open = (schemaId: string) => {
  const schema = Gio.SettingsSchemaSource.get_default()!.lookup(schemaId, true);
  return schema ? new Gio.Settings({ settings_schema: schema }) : null;
};

export class SystemSettings {
  constructor(private _store: Gio.Settings) {}

  takeShortcuts(accelerators: string[]) {
    this._restore((schemaId) => KEYBINDING_SCHEMAS.includes(schemaId));
    const taken = new Set(accelerators.map(normalize));
    for (const schemaId of KEYBINDING_SCHEMAS) {
      const settings = open(schemaId);
      if (!settings) continue;
      for (const key of settings.settings_schema.list_keys()) {
        const value = settings.get_value(key);
        if (value.get_type_string() !== "as") continue;
        const old = value.deepUnpack<string[]>();
        const kept = old.filter((a) => !taken.has(normalize(a)));
        if (kept.length !== old.length)
          this._override(schemaId, key, new GLib.Variant("as", kept));
      }
    }
  }

  fixWorkspaces(count: number) {
    this._override(
      "org.gnome.mutter",
      "dynamic-workspaces",
      new GLib.Variant("b", false),
    );
    this._override(
      "org.gnome.desktop.wm.preferences",
      "num-workspaces",
      new GLib.Variant("i", count),
    );
  }

  focusOnHover(enabled: boolean) {
    const schema = "org.gnome.desktop.wm.preferences";
    if (enabled)
      this._override(schema, "focus-mode", new GLib.Variant("s", "sloppy"));
    else this._restore((id, key) => id === schema && key === "focus-mode");
  }

  private _saved(): Saved[] {
    return JSON.parse(this._store.get_string("saved-settings") || "[]");
  }

  private _override(schemaId: string, key: string, value: GLib.Variant) {
    const settings = open(schemaId);
    if (!settings) return;
    const saved = this._saved();
    if (!saved.some(([id, k]) => id === schemaId && k === key)) {
      saved.push([
        schemaId,
        key,
        settings.get_user_value(key)?.print(true) ?? null,
      ]);
      this._store.set_string("saved-settings", JSON.stringify(saved));
    }
    settings.set_value(key, value);
  }

  restore() {
    this._restore(() => true);
  }

  private _restore(matches: (schemaId: string, key: string) => boolean) {
    const saved = this._saved();
    for (const [schemaId, key, value] of saved.filter(([id, k]) =>
      matches(id, k),
    )) {
      const settings = open(schemaId);
      if (value === null) settings?.reset(key);
      else
        settings?.set_value(key, GLib.Variant.parse(null, value, null, null));
    }
    const rest = saved.filter(([id, k]) => !matches(id, k));
    if (rest.length)
      this._store.set_string("saved-settings", JSON.stringify(rest));
    else this._store.reset("saved-settings");
  }
}
