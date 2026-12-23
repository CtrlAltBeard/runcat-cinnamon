// RunCat for Cinnamon
// Adapted from Jas0nG/RunCat_for_Linux (Apache-2.0) — https://github.com/Jas0nG/RunCat_for_Linux
// Runners from runcat-dev/RunnerGallery (Apache-2.0) — https://github.com/runcat-dev/RunnerGallery
// Originally inspired by Kyome22/RunCat_for_windows — https://github.com/Kyome22/RunCat_for_windows

const Applet = imports.ui.applet;
const Lang = imports.lang;
const Mainloop = imports.mainloop;
const Settings = imports.ui.settings;
const GLib = imports.gi.GLib;
const St = imports.gi.St;
const Clutter = imports.gi.Clutter;
const GdkPixbuf = imports.gi.GdkPixbuf;
let Cogl = null;
try { Cogl = imports.gi.Cogl; } catch (e) { Cogl = null; }

const UUID = "runcat";

// Frame interval (ms) per CPU usage bucket: <10%, 10-20, 20-40, 40-60, 60-80, >=80
const INTERVALS_MS = [500, 300, 200, 100, 70, 50];
const CPU_SAMPLE_MS = 1000;

function bytesToString(bytes) {
    try {
        return new TextDecoder("utf-8").decode(bytes);
    } catch (e) {
        return imports.byteArray.toString(bytes);
    }
}

// Accepts "#RGB", "#RRGGBB", "#RRGGBBAA", "rgb(r,g,b)" and "rgba(r,g,b,a)"
function hexToRgb(color) {
    if (typeof color !== "string")
        return null;
    let h = color.trim();
    const rgbaMatch = h.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
    if (rgbaMatch)
        return [Number(rgbaMatch[1]), Number(rgbaMatch[2]), Number(rgbaMatch[3])];
    if (h.charAt(0) === "#")
        h = h.slice(1);
    if (h.length === 3)
        h = h.split("").map(function (c) { return c + c; }).join("");
    if (h.length === 6)
        h += "ff";
    if (h.length !== 8 || /[^0-9a-fA-F]/.test(h))
        return null;
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

// Recolor a monochrome frame to rgb, preserving its alpha channel, and save it to dstPath.
function tintFrame(srcPath, dstPath, rgb) {
    const pixbuf = GdkPixbuf.Pixbuf.new_from_file(srcPath);
    const n = pixbuf.get_n_channels();
    const hasAlpha = n === 4;
    const rowstride = pixbuf.get_rowstride();
    const w = pixbuf.get_width();
    const h = pixbuf.get_height();
    const px = pixbuf.get_pixels();
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            const i = y * rowstride + x * n;
            if (!hasAlpha || px[i + 3] > 0) {
                px[i] = rgb[0];
                px[i + 1] = rgb[1];
                px[i + 2] = rgb[2];
            }
        }
    }
    // get_pixels() returns a copy on modern cjs/gjs, so rebuild the pixbuf from the mutated buffer
    const tinted = GdkPixbuf.Pixbuf.new_from_bytes(GLib.Bytes.new(px),
        pixbuf.get_colorspace(), hasAlpha, pixbuf.get_bits_per_sample(), w, h, rowstride);
    GLib.mkdir_with_parents(GLib.path_get_dirname(dstPath), 0o755);
    tinted.savev(dstPath, "png", [], []);
}

function MyApplet(metadata, orientation, panel_height, instance_id) {
    this._init(metadata, orientation, panel_height, instance_id);
}

MyApplet.prototype = {
    __proto__: Applet.IconApplet.prototype,

    _init: function (metadata, orientation, panel_height, instance_id) {
        Applet.IconApplet.prototype._init.call(this, orientation, panel_height, instance_id);

        this._appletDir = metadata.path || GLib.get_home_dir() + "/.local/share/cinnamon/applets/" + UUID;
        this._manifest = [];
        try {
            const [ok, contents] = GLib.file_get_contents(this._appletDir + "/runners/manifest.json");
            if (ok)
                this._manifest = JSON.parse(bytesToString(contents)).runners || [];
        } catch (e) {
            global.logError("[" + UUID + "] failed to load runners/manifest.json: " + e);
        }

        this._frameIndex = 0;
        this._intervalMs = INTERVALS_MS[0];
        this._intervalList = INTERVALS_MS.slice();
        this._cpuUsage = 0;
        this._prevCpu = null;
        this._frames = [];
        this._cpuSource = null;
        this._frameSource = null;
        this._frameAspect = 1;
        this._currentFrame = null;
        this._lastRenderHeight = -1;

        // When Cogl is available we render frames ourselves at their natural
        // aspect ratio (w x h) via Clutter.Image, so wide runners are not
        // squished into St.Icon's square; otherwise fall back to St.Icon.
        this._iconImage = null;
        this._iconActor = null;
        if (Cogl !== null) {
            try {
                this._iconImage = new Clutter.Image();
                this._iconActor = new Clutter.Actor({ content: this._iconImage });
                this._applet_icon_box.set_child(this._iconActor);
            } catch (e) {
                global.logError("[" + UUID + "] Clutter.Image unavailable, using St.Icon: " + e);
                this._iconImage = null;
                this._iconActor = null;
            }
        }

        this.settings = new Settings.AppletSettings(this, UUID, instance_id);
        this.settings.bindProperty(Settings.BindingDirection.IN,
            "runner", "runner", this.on_settings_changed, null);
        this.settings.bindProperty(Settings.BindingDirection.IN,
            "icon_color", "icon_color", this.on_settings_changed, null);
        this.settings.bindProperty(Settings.BindingDirection.IN,
            "show_percentage", "show_percentage", this.on_settings_changed, null);
        this.settings.bindProperty(Settings.BindingDirection.IN,
            "icon_size", "icon_size", this.on_settings_changed, null);
        this.settings.bindProperty(Settings.BindingDirection.IN,
            "label_size", "label_size", this.on_settings_changed, null);
        this.settings.bindProperty(Settings.BindingDirection.IN,
            "positive_correlation", "positive_correlation", this.on_settings_changed, null);

        this._cpuLabel = new St.Label({
            text: "",
            y_align: Clutter.ActorAlign.CENTER,
            style_class: "runcat-cpu-label"
        });
        this.actor.add_child(this._cpuLabel);

        this.set_applet_tooltip("RunCat");

        this.on_settings_changed();

        this._sampleCpu();
        this._cpuSource = Mainloop.timeout_add(CPU_SAMPLE_MS, Lang.bind(this, this._sampleCpu));
    },

    _runnerEntry: function () {
        for (let i = 0; i < this._manifest.length; i++) {
            if (this._manifest[i].id === this.runner)
                return this._manifest[i];
        }
        return this._manifest.length > 0 ? this._manifest[0] : null;
    },

    on_settings_changed: function () {
        // index 0 = lowest CPU bucket; reversed when speed is negatively correlated with CPU
        this._intervalList = INTERVALS_MS.slice();
        if (!this.positive_correlation)
            this._intervalList.reverse();

        this._buildFrames();
        this._startFrames();
        this._updateLabel();
        this._applyIconSize();
    },

    _buildFrames: function () {
        const entry = this._runnerEntry();
        this._frames = [];
        if (!entry) {
            global.logError("[" + UUID + "] no runner found in manifest");
            return;
        }
        const rgb = entry.type === "monochrome" ? hexToRgb(this.icon_color) : null;
        const baseDir = this._appletDir + "/runners/" + entry.id;
        let cacheDir = null;
        if (rgb) {
            const safeColor = String(this.icon_color).replace(/[^0-9a-zA-Z]/g, "");
            cacheDir = GLib.get_user_cache_dir() + "/" + UUID + "/" + entry.id + "-" + safeColor;
        }
        for (let i = 0; i < entry.frames; i++) {
            const src = baseDir + "/frames/" + entry.id + "-frame-" + i + ".png";
            if (!GLib.file_test(src, GLib.FileTest.EXISTS)) {
                global.logError("[" + UUID + "] missing frame: " + src);
                continue;
            }
            let path = src;
            if (cacheDir) {
                const dst = cacheDir + "/frame-" + i + ".png";
                try {
                    if (!GLib.file_test(dst, GLib.FileTest.EXISTS))
                        tintFrame(src, dst, rgb);
                    path = dst;
                } catch (e) {
                    global.logError("[" + UUID + "] tinting failed, using original frame: " + e);
                    path = src;
                }
            }
            this._frames.push(path);
        }
        try {
            const pb = GdkPixbuf.Pixbuf.new_from_file(baseDir + "/frames/" + entry.id + "-frame-0.png");
            this._frameAspect = pb.get_width() / pb.get_height();
        } catch (e) {
            this._frameAspect = 1;
        }
    },

    _startFrames: function () {
        if (this._frameSource !== null) {
            Mainloop.source_remove(this._frameSource);
            this._frameSource = null;
        }
        if (this._frames.length === 0)
            return;
        this._frameIndex = 0;
        this._setIcon(this._frames[0]);
        this._frameSource = Mainloop.timeout_add(this._intervalMs, Lang.bind(this, this._frameLoop));
    },

    _frameLoop: function () {
        this._frameIndex = (this._frameIndex + 1) % this._frames.length;
        this._setIcon(this._frames[this._frameIndex]);
        // re-schedule with the current interval, like time.sleep(update_interval[0]) in the original
        this._frameSource = Mainloop.timeout_add(this._intervalMs, Lang.bind(this, this._frameLoop));
        return false;
    },

    _setIcon: function (path) {
        this._currentFrame = path;
        this._renderIcon();
    },

    // Effective display height: the custom icon_size if set, else the panel icon size
    _effectiveIconHeight: function () {
        if (this.icon_size > 0)
            return this.icon_size;
        if (typeof this.getPanelIconSize === "function") {
            const s = this.getPanelIconSize(St.IconType.FULLCOLOR);
            if (s > 0)
                return s;
        }
        return 24;
    },

    _applyIconSize: function () {
        this._renderIcon();
    },

    // Custom actor: draw the frame at height h and width h * aspect, so wide
    // runners get horizontal room instead of being squished into a square.
    // Fallback: plain St.Icon at height h.
    _renderIcon: function () {
        if (!this._currentFrame)
            return;
        const h = this._effectiveIconHeight();
        this._lastRenderHeight = h;
        const aspect = this._frameAspect > 0 ? this._frameAspect : 1;
        const w = Math.max(1, Math.round(h * aspect));
        if (this._iconActor && this._iconImage) {
            try {
                const pb = GdkPixbuf.Pixbuf.new_from_file_at_scale(this._currentFrame, w, h, false);
                const fmt = pb.get_n_channels() === 4 ? Cogl.PixelFormat.RGBA_8888 : Cogl.PixelFormat.RGB_888;
                this._iconImage.set_data(pb.get_pixels(), fmt, w, h, pb.get_rowstride());
                this._iconActor.set_size(w, h);
            } catch (e) {
                global.logError("[" + UUID + "] failed to render frame " + this._currentFrame + ": " + e);
            }
        } else {
            this.set_applet_icon_path(this._currentFrame);
            if (this._applet_icon)
                this._applet_icon.set_icon_size(h);
        }
        this._applyLabelSize();
    },

    // The CPU label uses the custom label_size if set, else half the effective icon height
    _applyLabelSize: function () {
        if (!this._cpuLabel)
            return;
        const h = this._effectiveIconHeight();
        const size = this.label_size > 0 ? this.label_size : Math.max(8, Math.round(h / 2));
        this._cpuLabel.style = "font-size: " + size + "px;";
    },

    on_panel_height_changed: function () {
        this._applyIconSize();
    },

    on_panel_icon_size_changed: function (size) {
        this._applyIconSize();
    },

    _sampleCpu: function () {
        const times = this._readCpuTimes();
        if (times !== null) {
            if (this._prevCpu !== null) {
                const dTotal = times.total - this._prevCpu.total;
                const dIdle = times.idle - this._prevCpu.idle;
                if (dTotal > 0) {
                    this._cpuUsage = Math.max(0, Math.min(100, (1 - dIdle / dTotal) * 100));
                    this._intervalMs = this._intervalForUsage(this._cpuUsage);
                    this.set_applet_tooltip("CPU: " + Math.round(this._cpuUsage) + "%");
                    this._updateLabel();
                }
            }
            this._prevCpu = times;
        }
        // pick up panel/icon size changes even if a signal was missed
        if (this._effectiveIconHeight() !== this._lastRenderHeight)
            this._renderIcon();
        return true;
    },

    _readCpuTimes: function () {
        try {
            const [ok, contents] = GLib.file_get_contents("/proc/stat");
            if (!ok)
                return null;
            const line = bytesToString(contents).split("\n")[0];
            if (!line.startsWith("cpu"))
                return null;
            const parts = line.trim().split(/\s+/).slice(1).map(function (n) { return parseInt(n, 10); });
            const idle = parts[3] + (parts[4] || 0); // idle + iowait
            const total = parts.reduce(function (a, b) { return a + b; }, 0);
            return { idle: idle, total: total };
        } catch (e) {
            global.logError("[" + UUID + "] failed to read /proc/stat: " + e);
            return null;
        }
    },

    _intervalForUsage: function (usage) {
        const list = this._intervalList;
        if (usage < 10) return list[0];
        if (usage < 20) return list[1];
        if (usage < 40) return list[2];
        if (usage < 60) return list[3];
        if (usage < 80) return list[4];
        return list[5];
    },

    _updateLabel: function () {
        if (!this._cpuLabel)
            return;
        this._cpuLabel.visible = !!this.show_percentage;
        if (this._cpuLabel.visible)
            this._cpuLabel.set_text(Math.round(this._cpuUsage) + "%");
    },

    on_applet_removed_from_panel: function () {
        if (this._cpuSource !== null) {
            Mainloop.source_remove(this._cpuSource);
            this._cpuSource = null;
        }
        if (this._frameSource !== null) {
            Mainloop.source_remove(this._frameSource);
            this._frameSource = null;
        }
        if (this.settings && this.settings.finalize)
            this.settings.finalize();
    }
};

function main(metadata, orientation, panel_height, instance_id) {
    return new MyApplet(metadata, orientation, panel_height, instance_id);
}
