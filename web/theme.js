// Helpers for the [Dynamic] palette: make sure it exists, read it, save it,
// and fetch the built-in dark/light presets for "reset".

import { clone } from "./model.js";

export const PALETTE_ID = "dynamic";
export const PALETTE_NAME = "Dynamic";

const colorPalette = (app) => app.extensionManager.colorPalette;

export function getCustomPalettes(app) {
    return app.ui.settings.getSettingValue("Comfy.CustomColorPalettes", {}) ?? {};
}

export function getDynamicPalette(app) {
    const found = getCustomPalettes(app)[PALETTE_ID];
    return found ? clone(found) : null;
}

// The "base theme" is what a setting returns to when you press its reset button. It is
// remembered per browser: id, name and a full copy of the preset.
const BASE_KEY = "DynamicTheme.base";

export function getStoredBase() {
    try {
        const b = JSON.parse(localStorage.getItem(BASE_KEY) ?? "null");
        return b?.preset?.colors ? b : null;
    } catch {
        return null;
    }
}

export function storeBase(id, name, preset) {
    try {
        localStorage.setItem(BASE_KEY, JSON.stringify({ id, name, preset: clone(preset) }));
    } catch {
        /* storage may be unavailable; reset just won't have a base then */
    }
}

// Creates [Dynamic] (a copy of whatever theme is active) the first time.
// addCustomColorPalette() marks the new preset as active in the store,
// so we load the previous theme again to keep the user's real theme untouched.
export async function ensureDynamicPalette(app) {
    if (getDynamicPalette(app)) return;

    const cp = colorPalette(app);
    const active = cp.getActiveColorPalette();
    const previousId = active.id;

    const base = clone(active);
    base.id = PALETTE_ID;
    base.name = PALETTE_NAME;

    await cp.addCustomColorPalette(base);
    await cp.loadColorPalette(previousId);
    storeBase(previousId, active.name ?? previousId, active);
}

// Replace the stored palette with the edited one and switch to it.
export async function saveDynamicPalette(app, palette) {
    const cp = colorPalette(app);
    const updated = clone(palette);
    updated.id = PALETTE_ID;
    updated.name = PALETTE_NAME;

    await cp.deleteCustomColorPalette(PALETTE_ID);
    await cp.addCustomColorPalette(updated);
    await cp.loadColorPalette(PALETTE_ID);
}

// ComfyUI's built-in themes (ids from its own preset list). There is no API to
// list them, so they're named here; loading an unknown id just fails with an error.
export const STOCK_THEMES = [
    { id: "dark", name: "Dark (Default)" },
    { id: "light", name: "Light" },
    { id: "classic", name: "Classic" },
    { id: "solarized", name: "Solarized" },
    { id: "arc", name: "Arc" },
    { id: "nord", name: "Nord" },
    { id: "github", name: "GitHub" },
    { id: "fennec", name: "Fennec Girl" },
    { id: "morning-class", name: "Morning Class" },
];

// the user's own themes, except Dynamic itself
export function listCustomThemes(app) {
    return Object.values(getCustomPalettes(app))
        .filter((p) => p?.id && p.id !== PALETTE_ID)
        .map((p) => ({ id: p.id, name: p.name ?? p.id }));
}

export function activePaletteId(app) {
    return colorPalette(app).getActiveColorPalette().id;
}

// Re-apply a saved theme through ComfyUI itself (drops any live preview).
export async function restorePalette(app, id) {
    await colorPalette(app).loadColorPalette(id);
}

// Read a built-in or custom preset ("dark" / "light") straight from ComfyUI, so the
// defaults always match the installed frontend. This briefly switches theme and
// switches back (the active palette is the only way to read a preset).
export async function getBuiltinPreset(app, id) {
    const cp = colorPalette(app);
    const previous = cp.getActiveColorPalette().id;
    try {
        await cp.loadColorPalette(id);
        const preset = clone(cp.getActiveColorPalette());
        if (preset.id !== id) throw new Error(`Could not load the "${id}" palette`);
        return preset;
    } finally {
        if (previous !== id) await cp.loadColorPalette(previous);
    }
}
