# RunCat for Cinnamon

A cute running character on your Cinnamon panel. The running speed depends on your CPU usage, shown in the tooltip and optionally as a percentage next to the icon.

This is a Cinnamon applet (Xlet) port of [Jas0nG/RunCat_for_Linux](https://github.com/Jas0nG/RunCat_for_Linux), with **53 runners** from [runcat-dev/RunnerGallery](https://github.com/runcat-dev/RunnerGallery) and a tintable icon color inspired by [alasrjadeed/RunCat-Lumina](https://github.com/alasrjadeed/RunCat-Lumina). Original concept by [Kyome22/RunCat_for_windows](https://github.com/Kyome22/RunCat_for_windows).

## Features

- 53 runners (cats, dogs, fox, deer, dinosaur, rubber duck, …) — pick one in the applet settings
- Monochrome runners are tinted to any custom color (white by default, suits dark panels); color runners keep their colors
- Optional CPU percentage label next to the icon
- Customizable icon size (or automatic, following the panel); wide runners keep their aspect ratio — the applet grows horizontally instead of squishing them (when Cogl/Clutter.Image is available, otherwise plain square St.Icon)
- "Higher CPU = faster runner" toggle (default: runner slows down under load)
- Live CPU % in the tooltip

## Install

```bash
./install.sh
```

`install.sh` copies the applet into `~/.local/share/cinnamon/applets/runcat` — the usual Cinnamon Spices way, where the folder name must match the uuid. To reinstall after changes, just run it again.

Or manually, copying this directory into Cinnamon's applet directory:

```bash
mkdir -p ~/.local/share/cinnamon/applets
cp -r "$(pwd)" ~/.local/share/cinnamon/applets/runcat
```

Then restart Cinnamon (X11: `Alt+F2`, type `r`, Enter — on Wayland log out and back in) and enable the applet in **Settings → Applets** (or run `cinnamon-settings applets`).

To uninstall: `rm -rf ~/.local/share/cinnamon/applets/runcat` and remove the applet in **Settings → Applets**.

## Settings

Right-click the applet → **Configure...**:

- **Runner** — the character that runs on the panel
- **Icon color** — tint for monochrome runners (ignored for color runners)
- **Icon size** — fixed size in px, or 0 to match the panel icon size
- **CPU label size** — font size of the % label in px, 0 = automatic (half the icon height)
- **Show CPU percentage next to the icon**
- **Higher CPU usage = faster runner**

## How it works

`applet.js` samples the aggregate CPU line of `/proc/stat` once per second, maps the usage to a frame interval (500/300/200/100/70/50 ms across the buckets <10/10–20/20–40/40–60/60–80/≥80 %), and cycles the runner's frames from `runners/<id>/frames/` at that interval. Monochrome frames are recolored at runtime with GdkPixbuf and cached in `~/.cache/runcat/`.

## Repo layout

```
├── applet.js            the applet
├── metadata.json        uuid runcat
├── settings-schema.json applet settings (runner list, colors, sizes)
├── stylesheet.css
├── install.sh
├── runners/             53 runners from runcat-dev/RunnerGallery
│   ├── manifest.json    generated index consumed by applet.js
│   ├── AUTHORS.md       per-runner attribution
│   └── <id>/{frames,metadata.json,preview.png}
```

Runners are bundled from [RunnerGallery](https://github.com/runcat-dev/RunnerGallery). To add or update one, copy its `frames/` and `metadata.json` into `runners/<id>/`, then register it in `runners/manifest.json` and in the `runner` options of `settings-schema.json`.

## Credits and license

Code adapted from [Jas0nG/RunCat_for_Linux](https://github.com/Jas0nG/RunCat_for_Linux) and runner frames from [runcat-dev/RunnerGallery](https://github.com/runcat-dev/RunnerGallery) — both **Apache License 2.0**, see [LICENSE](LICENSE). Per-runner authors are listed in [runners/AUTHORS.md](runners/AUTHORS.md). Original concept by [Kyome22/RunCat_for_windows](https://github.com/Kyome22/RunCat_for_windows).

## Made with

This project was made with [Mistral AI](https://mistral.ai) (Mistral Vibe).
