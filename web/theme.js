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

// Read a built-in preset ("dark" / "light") straight from ComfyUI, so the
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
