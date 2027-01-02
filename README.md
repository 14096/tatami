# Tatami

Tiled windows for GNOME.

![Tatami](docs/demo.gif)

## Install

### From a release

Download the `.shell-extension.zip` file from the
[releases page](https://github.com/14096/tatami/releases), then:

```sh
gnome-extensions install --force tatami@14096.github.io.shell-extension.zip
# log out and back in
gnome-extensions enable tatami@14096.github.io
```

### From source

Requires GNOME Shell 51, Node.js with npm, `make` and `glib-compile-schemas`.
The first build downloads the development packages with npm.

```sh
make install
# log out and back in (GNOME on Wayland only finds new extensions at login)
make enable
```

## Project layout

| Path          | Contents                                           |
| ------------- | -------------------------------------------------- |
| `src/layout/` | the tiling tree and geometry, independent of GNOME |
| `src/shell/`  | windows, key bindings, tab bars and GNOME settings |
| `src/prefs/`  | the pages of the preferences window                |
| `extension/`  | metadata, stylesheet and settings schema           |
| `tests/`      | tests of the layout logic                          |

## Default keys

| Keys                          | Action                           |
| ----------------------------- | -------------------------------- |
| `Mod+Return` / `Mod+d`        | terminal / application launcher  |
| `Mod+h j k l` or arrows       | focus left, down, up, right      |
| `Mod+Shift+h j k l` or arrows | move window                      |
| `Mod+1`…`Mod+0`               | go to workspace 1–10             |
| `Mod+Shift+1`…`Mod+Shift+0`   | send window to workspace 1–10    |
| `Mod+b` / `Mod+v`             | split horizontally / vertically  |
| `Mod+s` / `Mod+w` / `Mod+e`   | stacking / tabbed / toggle split |
| `Mod+f`                       | fullscreen                       |
| `Mod+a`                       | focus parent container           |
| `Mod+t`                       | toggle floating                  |
| `Mod+r`                       | resize mode                      |

In resize mode, `h` / `l` (or left / right) shrink and grow the width, `k` / `j` (or up / down)
shrink and grow the height, and `Return` or `Escape` leaves.

With the default of three workspaces, only `Mod+1` to `Mod+3` have a workspace to go to.
Raise **Workspaces** to use the others.

## GNOME settings

While tiling is on, tatami removes GNOME shortcuts that use the same keys, and sets a fixed
number of workspaces (and the focus mode, with **Focus on hover**). Turning tiling off or
disabling the extension restores your settings. Custom shortcuts defined in GNOME Settings
are not touched.

## Uninstall

```sh
make uninstall
```

For an install from a release, use `gnome-extensions disable tatami@14096.github.io` and then
`gnome-extensions uninstall tatami@14096.github.io`.

Run these from inside your GNOME session, so that the extension can be disabled and restore your
settings before it is removed.
