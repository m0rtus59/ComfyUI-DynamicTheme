// Live preview: paints the palette being edited straight onto the page, without
// saving anything. It mirrors what ComfyUI does when a theme is applied, but only
// for the plain color keys. When the editor closes without saving, the real theme
// is re-applied through the official API, which overwrites all of this.

import { parseColor } from "./color.js";

// ComfyUI derives UI tokens a palette doesn't list from the older keys (first existing key wins).
// This mirrors its own derivation, so e.g. --input follows WIDGET_BGCOLOR.
const DERIVED_TOKENS = {
    background: [["comfy_base", "interface-panel-surface"], ["comfy_base", "comfy-menu-bg"]],
    foreground: [["comfy_base", "fg-color"]],
    "muted-foreground": [["comfy_base", "descrip-text"]],
    border: [["comfy_base", "interface-stroke"]],
    accent: [["comfy_base", "interface-panel-hover-surface"], ["comfy_base", "interface-button-hover-surface"]],
    muted: [["comfy_base", "interface-panel-selected-surface"]],
    card: [["comfy_base", "comfy-menu-secondary-bg"]],
    secondary: [["litegraph_base", "NODE_DEFAULT_COLOR"]],
    input: [["litegraph_base", "WIDGET_BGCOLOR"]],
    node: [["litegraph_base", "NODE_DEFAULT_BGCOLOR"]],
    "node-foreground": [["litegraph_base", "NODE_TEXT_COLOR"]],
    "node-header": [["litegraph_base", "NODE_DEFAULT_COLOR"]],
    "node-border": [["litegraph_base", "WIDGET_OUTLINE_COLOR"]],
};

// handled separately (not plain colors on the LiteGraph object)
const CANVAS_ONLY = new Set(["CLEAR_BACKGROUND_COLOR", "BACKGROUND_IMAGE"]);

export function settingWallpaper(app) {
    try {
        return app.ui.settings.getSettingValue("Comfy.Canvas.BackgroundImage", "") || "";
    } catch {
        return "";
    }
}

export function applyPreview(app, palette) {
    const root = document.documentElement;
    const css = root.style;
    const colors = palette.colors ?? {};
    const theme = colors.theme ?? {};
    const base = colors.comfy_base ?? {};
    const lg = colors.litegraph_base ?? {};

    // CSS variables
    for (const [name, sources] of Object.entries(DERIVED_TOKENS)) {
        if (name in theme) continue;
        const hit = sources.map(([group, key]) => colors[group]?.[key]).find(Boolean);
        if (hit) css.setProperty(`--${name}`, hit);
    }
    for (const [k, v] of Object.entries(theme)) if (typeof v === "string") css.setProperty(`--${k}`, v);
    for (const [k, v] of Object.entries(base)) if (k !== "bg-img" && typeof v === "string") css.setProperty(`--${k}`, v);
    for (const [k, v] of Object.entries(colors.node_slot ?? {})) css.setProperty(`--color-datatype-${k}`, v);

    css.colorScheme = palette.light_theme ? "light" : "dark";
    if (palette.stylesheet) root.dataset.theme = palette.stylesheet;
    else delete root.dataset.theme;

    // LiteGraph globals (node colors, widgets...)
    const LG = window.LiteGraph;
    if (LG) {
        for (const [k, v] of Object.entries(lg)) {
            if (CANVAS_ONLY.has(k) || typeof v !== "string" || !parseColor(v)) continue;
            if (k in LG) LG[k] = v;
        }
    }

    const wp = settingWallpaper(app) || (palette.canvas_background_mode === "cover" ? lg.BACKGROUND_IMAGE : "");
    if (wp) css.setProperty("--bg-img", `url('${wp}')`);
    else css.removeProperty("--bg-img");

    // the canvas itself
    const cv = app.canvas;
    if (cv) {
        cv.node_title_color = lg.NODE_TITLE_COLOR ?? cv.node_title_color;
        cv.default_link_color = lg.LINK_COLOR ?? cv.default_link_color;
        // same rule as ComfyUI: a wallpaper (the "Canvas background image" setting, or a
        // palette in "cover" mode) makes the canvas transparent and wins over the color
        const wallpaper = settingWallpaper(app) || (palette.canvas_background_mode === "cover" ? lg.BACKGROUND_IMAGE : "");
        cv.background_image = wallpaper ? "" : lg.BACKGROUND_IMAGE ?? "";
        cv.clear_background_color = wallpaper ? "transparent" : lg.CLEAR_BACKGROUND_COLOR ?? cv.clear_background_color;
        cv._pattern = undefined;
        for (const [type, v] of Object.entries(colors.node_slot ?? {})) {
            if (cv.default_connection_color_byType) cv.default_connection_color_byType[type] = v;
            if (window.LGraphCanvas?.link_type_colors) window.LGraphCanvas.link_type_colors[type] = v;
        }
        cv.setDirty?.(true, true);
    }
}
