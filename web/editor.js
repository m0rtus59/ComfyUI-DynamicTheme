import {
    PALETTE_ID, PALETTE_NAME, STOCK_THEMES, activePaletteId, getBuiltinPreset, getDynamicPalette, getStoredBase, listCustomThemes, restorePalette, saveDynamicPalette, storeBase,
} from "./theme.js";
import { applyPreview, settingWallpaper } from "./preview.js";
import { formatColor, hslToRgb, parseColor } from "./color.js";
import { applyEdit, beginEdit, clone, editableKeys, getHsl, getRaw, setRaw } from "./model.js";
import {
    FAMILIES, HARMONIES, SLIDERS, SLOTS, applyHarmony, applySliders, invertFamily, selectionKeys, slotById, slotColor, slotKeys, slotsOf,
} from "./slots.js";
import { createPicker } from "./picker.js";

const GROUP_LABELS = {
    comfy_base: "Interface",
    litegraph_base: "Canvas & nodes",
    theme: "Design tokens",
    node_slot: "Slot types",
};

function el(tag, props = {}, ...kids) {
    const { style, dataset, ...rest } = props;
    const node = Object.assign(document.createElement(tag), rest);
    if (style) Object.assign(node.style, style);
    if (dataset) Object.assign(node.dataset, dataset);
    node.append(...kids);
    return node;
}

const css = (hsl) => (hsl ? formatColor(hslToRgb(hsl)) : "transparent");

export function createEditor(app) {
    document.head.appendChild(
        el("link", { rel: "stylesheet", href: new URL("./editor.css", import.meta.url).href })
    );

    // ---- state ---------------------------------------------------------------
    let work = null;      // the palette being edited
    let original = null;  // as last saved, for the "unsaved" marker
    let base = null;      // snapshot the group sliders work from
    let baseDirty = true; // work changed outside the sliders -> re-snapshot
    let edit = null;      // snapshot of the keys being dragged in the picker
    let tab = "main";
    let follow = true;    // main color drags its shades along
    let filter = "";
    const sliders = {};
    const selected = { main: "ui", extended: null };
    let restoreId = null;     // theme to bring back if the editor closes without saving
    let previewing = false;   // live preview has touched the page
    let previewQueued = false;
    let gridImage = "";       // the palette's background image, remembered for the checkbox
    let swatches = [];    // {el, color(), btn, modified()} repainted whenever colors change
    let baseTheme = null; // {id, name, preset}: what "Reset to base" returns to
    const sliderInputs = new Map();

    // ---- skeleton ------------------------------------------------------------
    const picker = createPicker({ onChange: onPick });
    const title = el("div", { className: "dt-sel-title" });
    const resetBtn = el("button", { type: "button", className: "dt-reset", textContent: "↺ Reset to base", onclick: () => resetEntry() });
    const titleRow = el("div", { className: "dt-titlerow" }, title, resetBtn);
    const subtitle = el("div", { className: "dt-sel-sub" });
    const whereLine = el("div", { className: "dt-where" });
    const followBox = el("input", { type: "checkbox", checked: true });
    const followRow = el("label", { className: "dt-follow" }, followBox, " Move its shades along");
    followBox.addEventListener("change", () => {
        follow = followBox.checked;
        edit = null;
    });
    const extras = el("div", { className: "dt-extras" });

    // Canvas only: why the canvas color may not show, and how the canvas is drawn
    const styleButtons = {};
    const STYLES = [
        { id: "solid", label: "Solid color", tip: "Plain color, no image" },
        { id: "tile", label: "Image tile", tip: "The palette's background image, repeated over the color (the stock grid)" },
        { id: "wallpaper", label: "Wallpaper", tip: "The palette's background image stretched to cover the canvas; the canvas color is ignored" },
    ];
    const styleRow = el("div", { className: "dt-seg" });
    for (const st of STYLES) {
        styleButtons[st.id] = el("button", { type: "button", textContent: st.label, title: st.tip, onclick: () => setCanvasStyle(st.id) });
        styleRow.append(styleButtons[st.id]);
    }
    const diagList = el("div", { className: "dt-diag" });
    const canvasBox = el("div", { className: "dt-canvasbox" },
        el("h3", { textContent: "How the canvas is drawn" }), styleRow, diagList);

    const canvasStyleOf = () => {
        const lg = work?.colors?.litegraph_base ?? {};
        if (!lg.BACKGROUND_IMAGE) return "solid";
        return work.canvas_background_mode === "cover" ? "wallpaper" : "tile";
    };

    function setCanvasStyle(style) {
        clearFlash();
        touched();
        work.colors.litegraph_base ??= {};
        work.colors.litegraph_base.BACKGROUND_IMAGE = style === "solid" ? "" : gridImage;
        if (style === "wallpaper") work.canvas_background_mode = "cover";
        else delete work.canvas_background_mode;
        edit = null;
        changed();
        syncCanvasBox();
    }

    // Facts about this install, read live, so "nothing happens" has an explanation.
    function canvasChecks() {
        const out = [];
        const wp = settingWallpaper(app);
        if (wp) {
            out.push({
                ok: false,
                text: `Settings → Appearance → Canvas background image is set (${wp.length > 60 ? wp.slice(0, 57) + "…" : wp}). While it is set, the canvas color is ignored and every theme's wallpaper is overridden.`,
                action: {
                    label: "Remove it",
                    run: async () => {
                        await app.ui.settings.setSettingValue("Comfy.Canvas.BackgroundImage", "");
                        changed();
                        syncCanvasBox();
                    },
                },
            });
        } else out.push({ ok: true, text: "No canvas background image is set in Settings." });

        const style = canvasStyleOf();
        if (style === "wallpaper") {
            out.push({ ok: false, text: "This palette draws its background image as a wallpaper, so the canvas color is ignored.", action: { label: "Use solid color", run: () => setCanvasStyle("solid") } });
        } else if (style === "tile") {
            out.push({ ok: true, text: "An image tile is drawn over the canvas color. The stock grid is opaque, so the color only shows through partly.", action: { label: "Use solid color", run: () => setCanvasStyle("solid") } });
        } else out.push({ ok: true, text: "The canvas is a solid color." });


        const live = app.canvas?.clear_background_color;
        if (live === "transparent") {
            out.push({ ok: false, text: "The canvas is transparent right now, so you're seeing the Panels & menus color behind it." });
        }
        return out;
    }

    function syncCanvasBox() {
        if (!work) return;
        const style = canvasStyleOf();
        for (const st of STYLES) {
            styleButtons[st.id].classList.toggle("active", st.id === style);
            styleButtons[st.id].disabled = st.id !== "solid" && !gridImage && style === "solid";
        }
        diagList.replaceChildren(
            ...canvasChecks().map((c) =>
                el("div", { className: `dt-check ${c.ok ? "ok" : "warn"}` },
                    el("span", { className: "dt-mark", textContent: c.ok ? "✓" : "⚠" }),
                    el("span", { className: "dt-checktext", textContent: c.text }),
                    ...(c.action ? [el("button", { type: "button", className: "dt-mini", textContent: c.action.label, onclick: c.action.run })] : []))
            )
        );
    }

    const left = el("div", { className: "dt-left" });
    const right = el("div", { className: "dt-right" }, titleRow, subtitle, whereLine, picker.el, followRow, extras);
    const status = el("div", { className: "dt-status" });

    const tabButtons = {
        main: el("button", { type: "button", className: "dt-tab", textContent: "Main", onclick: () => setTab("main") }),
        extended: el("button", { type: "button", className: "dt-tab", textContent: "Extended", onclick: () => setTab("extended") }),
    };
    const peekBtn = el("button", { type: "button", className: "dt-peek", textContent: "👁 Peek", title: "Hold to fade the editor and see the app behind it" });
    const peekOn = (e) => {
        peekBtn.setPointerCapture?.(e.pointerId);
        panel.classList.add("peek");
    };
    const peekOff = () => panel.classList.remove("peek");
    peekBtn.addEventListener("pointerdown", peekOn);
    peekBtn.addEventListener("pointerup", peekOff);
    peekBtn.addEventListener("pointercancel", peekOff);
    const header = el(
        "div",
        { className: "dt-header" },
        el("h2", { textContent: "Dynamic Theme" }),
        el("div", { className: "dt-tabs", role: "tablist" }, tabButtons.main, tabButtons.extended),
        peekBtn,
        el("button", { type: "button", className: "dt-x", textContent: "✕", title: "Close", onclick: () => requestClose() })
    );

    // "Base theme" menu: pick any stock theme (or one of your own) and modify it
    const baseMenu = el("div", { className: "dt-menu" });
    const baseBtn = el("button", { type: "button", textContent: "Base theme ▾", title: "Pick the theme you want to modify. This replaces all current colors." });
    baseBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        if (!baseMenu.classList.contains("open")) fillBaseMenu();
        baseMenu.classList.toggle("open");
    });
    function fillBaseMenu() {
        baseMenu.replaceChildren(el("div", { className: "dt-menu-h", textContent: "Stock themes" }));
        const add = (t) => baseMenu.append(el("button", { type: "button", textContent: `${t.id === baseTheme?.id ? "✓ " : ""}${t.name}`, onclick: () => doBase(t) }));
        STOCK_THEMES.forEach(add);
        const custom = listCustomThemes(app);
        if (custom.length) {
            baseMenu.append(el("div", { className: "dt-menu-h", textContent: "Your themes" }));
            custom.forEach(add);
        }
    }

    const fileInput = el("input", { type: "file", accept: ".json,application/json", style: { display: "none" } });
    fileInput.addEventListener("change", async () => {
        const file = fileInput.files?.[0];
        fileInput.value = "";
        if (file) await doImport(file);
    });

    const saveBtn = el("button", { type: "button", className: "dt-primary", textContent: "Save & Apply", onclick: () => doSave() });
    const footer = el(
        "div",
        { className: "dt-footer" },
        el("div", { className: "dt-foot-left" }, el("div", { className: "dt-menuwrap" }, baseBtn, baseMenu),
            el("button", { type: "button", textContent: "Import…", onclick: () => fileInput.click() }),
            el("button", { type: "button", textContent: "Export", onclick: doExport }), fileInput),
        status,
        el("div", { className: "dt-foot-right" }, el("button", { type: "button", textContent: "Close", onclick: () => requestClose() }), saveBtn)
    );

    const panel = el("div", { className: "dyntheme-panel" }, header, el("div", { className: "dt-body" }, left, right), footer);
    const overlay = el("div", { className: "dyntheme-overlay" }, panel);
    document.body.appendChild(overlay);

    panel.addEventListener("pointerdown", (e) => {
        if (!baseMenu.contains(e.target) && e.target !== baseBtn) baseMenu.classList.remove("open");
    });
    window.addEventListener(
        "keydown",
        (e) => {
            if (e.key !== "Escape" || !overlay.classList.contains("open")) return;
            e.stopPropagation();
            e.preventDefault();
            requestClose();
        },
        true
    );

    // ---- dragging: grab the title bar, double-click it to dock again ---------------
    const POS_KEY = "DynamicTheme.windowPos";
    let pos = null;
    const clampN = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
    function applyPos() {
        if (!pos) {
            Object.assign(panel.style, { position: "", left: "", top: "", margin: "" });
            return;
        }
        // Keep at least 60px of the title bar's draggable area (the <h2>, which stretches
        // across the header) on screen, so the window can always be grabbed back.
        const r = panel.getBoundingClientRect();
        const t = header.querySelector("h2").getBoundingClientRect();
        const grabLeft = t.left - r.left;
        const grabRight = t.right - r.left;
        pos.x = clampN(pos.x, 60 - grabRight, window.innerWidth - 60 - grabLeft);
        pos.y = clampN(pos.y, 0, window.innerHeight - 48);
        Object.assign(panel.style, { position: "fixed", left: `${pos.x}px`, top: `${pos.y}px`, margin: "0" });
    }
    const savePos = () => {
        try {
            if (pos) localStorage.setItem(POS_KEY, JSON.stringify(pos));
            else localStorage.removeItem(POS_KEY);
        } catch { /* storage may be unavailable */ }
    };
    let grab = null;
    header.addEventListener("pointerdown", (e) => {
        if (e.button !== 0 || e.target.closest("button, input, select")) return;
        const r = panel.getBoundingClientRect();
        grab = { dx: e.clientX - r.left, dy: e.clientY - r.top };
        header.setPointerCapture(e.pointerId);
        panel.classList.add("dragging");
    });
    header.addEventListener("pointermove", (e) => {
        if (!grab) return;
        pos = { x: e.clientX - grab.dx, y: e.clientY - grab.dy };
        applyPos();
    });
    const endDrag = () => {
        if (!grab) return;
        grab = null;
        panel.classList.remove("dragging");
        savePos();
    };
    header.addEventListener("pointerup", endDrag);
    header.addEventListener("pointercancel", endDrag);
    window.addEventListener("resize", () => pos && applyPos());

    // ---- helpers -------------------------------------------------------------
    const isDirty = () => !!work && JSON.stringify(work) !== JSON.stringify(original);

    function setStatus(text, kind = "") {
        status.textContent = text;
        status.className = `dt-status ${kind}`;
    }

    function refreshStatus() {
        if (status.dataset.sticky) return;
        setStatus(isDirty() ? "● Unsaved changes" : "", isDirty() ? "dirty" : "");
    }

    // a new edit replaces any leftover message ("Exported…") with the unsaved marker
    let flashTimer = null;
    const clearFlash = () => {
        clearTimeout(flashTimer);
        delete status.dataset.sticky;
    };

    function flash(text, kind) {
        setStatus(text, kind);
        status.dataset.sticky = "1";
        clearTimeout(flashTimer); // an older message's timer must not wipe this one
        flashTimer = setTimeout(() => {
            delete status.dataset.sticky;
            refreshStatus();
        }, 3500);
    }

    function currentSlot() {
        return tab === "main" ? slotById(selected.main) : null;
    }

    function currentColor() {
        if (tab === "main") return slotColor(work, currentSlot());
        return selected.extended ? getHsl(work, selected.extended) : null;
    }

    function currentKeys() {
        if (tab === "main") return selectionKeys(work, currentSlot(), follow);
        return selected.extended && getHsl(work, selected.extended) ? [selected.extended] : [];
    }

    function repaintSwatches() {
        for (const s of swatches) {
            s.el.style.background = css(s.color());
            s.btn?.classList.toggle("modified", !!s.modified?.());
        }
        syncReset();
        refreshStatus();
    }

    // ---- "reset to base": return one setting (and only it) to the base theme ------
    const sameColor = (a, b) => {
        const x = parseColor(a), y = parseColor(b);
        if (!x || !y) return a === b;
        return x.r === y.r && x.g === y.g && x.b === y.b && Math.abs(x.a - y.a) < 0.01;
    };
    const keyModified = (key) => {
        const b = baseTheme && getRaw(baseTheme.preset, key);
        return b !== undefined && b !== null && getRaw(work, key) !== undefined && !sameColor(getRaw(work, key), b);
    };
    const canvasStyleModified = () => {
        if (!baseTheme) return false;
        const lgBase = baseTheme.preset.colors?.litegraph_base ?? {};
        const lgWork = work.colors?.litegraph_base ?? {};
        return (lgWork.BACKGROUND_IMAGE ?? "") !== (lgBase.BACKGROUND_IMAGE ?? "") ||
            (work.canvas_background_mode ?? "tile") !== (baseTheme.preset.canvas_background_mode ?? "tile");
    };
    const slotModified = (slot) => slotKeys(work, slot).some(keyModified) || (slot.id === "canvas" && canvasStyleModified());
    const selectionModified = () => {
        if (!work || !baseTheme) return false;
        const slot = currentSlot();
        if (slot) return slotModified(slot);
        return !!selected.extended && keyModified(selected.extended);
    };

    function syncReset() {
        resetBtn.disabled = !selectionModified();
        resetBtn.title = baseTheme
            ? `Return this setting, and only this one, to its value in the base theme (${baseTheme.name})`
            : "Loading the base theme…";
    }

    function resetEntry() {
        if (!baseTheme || !selectionModified()) return;
        clearFlash();
        touched();
        const slot = currentSlot();
        const keys = slot ? slotKeys(work, slot) : [selected.extended];
        for (const k of keys) {
            const v = getRaw(baseTheme.preset, k);
            if (v !== undefined && v !== null) setRaw(work, k, v);
        }
        if (slot?.id === "canvas") {
            const lgBase = baseTheme.preset.colors?.litegraph_base ?? {};
            work.colors.litegraph_base ??= {};
            work.colors.litegraph_base.BACKGROUND_IMAGE = lgBase.BACKGROUND_IMAGE ?? "";
            if (baseTheme.preset.canvas_background_mode) work.canvas_background_mode = baseTheme.preset.canvas_background_mode;
            else delete work.canvas_background_mode;
        }
        edit = null;
        changed();
        const c = currentColor();
        if (c) {
            picker.set(c);
            picker.setWas(c);
        }
        syncCanvasBox();
        flash(`Returned to ${baseTheme.name}`, "ok");
    }

    // first run on this browser (or an older install): the base is the stock Dark theme
    async function loadDefaultBase() {
        try {
            const preset = await getBuiltinPreset(app, "dark");
            baseTheme = { id: "dark", name: "Dark (Default)", preset };
            storeBase("dark", baseTheme.name, preset);
            if (previewing && work) applyPreview(app, work); // reading the preset briefly re-applied the real theme
            repaintSwatches();
        } catch (err) {
            console.warn("[DynamicTheme] could not load the default base theme", err);
        }
    }

    // colors changed: refresh the swatches and show the result on the page right away
    function changed() {
        repaintSwatches();
        previewing = true;
        if (previewQueued) return;
        previewQueued = true;
        requestAnimationFrame(() => {
            previewQueued = false;
            if (!work || !overlay.classList.contains("open")) return;
            applyPreview(app, work);
            if (currentSlot()?.id === "canvas") syncCanvasBox(); // the checks read the live canvas
        });
    }

    function zeroSliders() {
        for (const [id, input] of sliderInputs) {
            sliders[id] = 0;
            input.value = 0;
            input.dispatchEvent(new Event("dt-sync"));
        }
    }

    // anything that changes colors outside the sliders
    function touched() {
        baseDirty = true;
        if (Object.values(sliders).some(Boolean)) zeroSliders();
    }

    // ---- picker -> palette ---------------------------------------------------
    function onPick(hsl) {
        clearFlash();
        if (!edit) {
            touched();
            edit = beginEdit(work, currentKeys());
        }
        if (!edit) return;
        applyEdit(work, edit, hsl);
        changed();
    }

    // ---- sliders -------------------------------------------------------------
    function onSlider(id, value) {
        clearFlash();
        if (baseDirty) {
            base = clone(work);
            baseDirty = false;
        }
        sliders[id] = value;
        work = applySliders(base, sliders);
        edit = null;
        changed();
        const c = currentColor();
        if (c) picker.set(c);
    }

    function buildSliders() {
        sliderInputs.clear();
        const box = el("div", { className: "dt-section" }, el("h3", { textContent: "Group sliders" }),
            el("p", { className: "dt-hint", textContent: "One slider moves many colors at once. Double-click a slider to zero it." }));
        for (const def of SLIDERS) {
            const out = el("span", { className: "dt-val", textContent: `0${def.unit}` });
            const input = el("input", { type: "range", min: def.min, max: def.max, step: 1, value: sliders[def.id] ?? 0, className: "dt-slider" });
            const sync = () => (out.textContent = `${Number(input.value) > 0 ? "+" : ""}${input.value}${def.unit}`);
            input.addEventListener("input", () => {
                sync();
                onSlider(def.id, Number(input.value));
            });
            input.addEventListener("dt-sync", sync);
            input.addEventListener("dblclick", () => {
                input.value = 0;
                sync();
                onSlider(def.id, 0);
            });
            sliderInputs.set(def.id, input);
            box.append(
                el("label", { className: "dt-slrow", title: def.hint },
                    el("span", { className: "dt-sllabel" }, def.label, el("small", { textContent: def.hint })),
                    input, out)
            );
            sync();
        }
        return box;
    }

    function buildHarmony() {
        const row = el("div", { className: "dt-chips" });
        for (const h of HARMONIES) {
            row.append(
                el("button", {
                    type: "button", className: "dt-chip", textContent: h.label, title: h.hint,
                    onclick: () => {
                        clearFlash();
                        applyHarmony(work, h);
                        touched();
                        edit = null;
                        changed();
                        const c = currentColor();
                        if (c) picker.set(c);
                    },
                })
            );
        }
        return el("div", { className: "dt-section" }, el("h3", { textContent: "Color theory" }),
            el("p", { className: "dt-hint", textContent: "Re-colors Link, Active link and Event link from the accent hue." }), row);
    }

    // ---- left column ---------------------------------------------------------
    function row(label, colorFn, onclick, id, tip, modifiedFn) {
        const sw = el("span", { className: "dt-dot" });
        const btn = el("button", { type: "button", className: "dt-item", dataset: { id }, title: tip ?? label, onclick }, sw, el("span", { textContent: label }));
        swatches.push({ el: sw, color: colorFn, btn, modified: modifiedFn });
        return btn;
    }

    function renderLeft() {
        swatches = [];
        left.replaceChildren();

        if (tab === "main") {
            for (const fam of FAMILIES) {
                const slots = slotsOf(fam.id).filter((s) => slotKeys(work, s).length);
                if (!slots.length) continue;
                const head = el("div", { className: "dt-famhead" }, el("div", { className: "dt-fam", textContent: fam.label }));
                if (fam.id === "text") {
                    head.append(el("button", {
                        type: "button", className: "dt-mini", textContent: "⇄ Invert",
                        title: "Flip all text colors light ↔ dark (for light themes with white text, or the other way round)",
                        onclick: () => {
                            clearFlash();
                            touched();
                            invertFamily(work, "text");
                            edit = null;
                            changed();
                            const c = currentColor();
                            if (c) picker.set(c);
                        },
                    }));
                }
                left.append(head);
                for (const s of slots) {
                    const b = row(s.label, () => slotColor(work, s), () => select(s.id), s.id,
                        `${slotKeys(work, s).length} setting(s): ${slotKeys(work, s).join(", ")}`, () => slotModified(s));
                    if (s.main) b.classList.add("main");
                    left.append(b);
                }
            }
        } else {
            const search = el("input", { type: "search", className: "dt-search", placeholder: "Filter colors…", value: filter });
            search.addEventListener("input", () => {
                filter = search.value.toLowerCase();
                renderExtendedList(list);
            });
            const list = el("div", { className: "dt-list" });
            left.append(search, list);
            renderExtendedList(list);
        }
        repaintSwatches();
    }

    function renderExtendedList(list) {
        swatches = swatches.filter((s) => s.el.isConnected && !list.contains(s.el));
        list.replaceChildren();
        const owner = new Map();
        for (const s of SLOTS) for (const k of s.keys) if (!owner.has(k)) owner.set(k, s.label);

        const groups = new Map();
        for (const k of editableKeys(work)) {
            if (filter && !k.name.toLowerCase().includes(filter) && !(owner.get(k.key) ?? "").toLowerCase().includes(filter)) continue;
            if (!groups.has(k.group)) groups.set(k.group, []);
            groups.get(k.group).push(k);
        }
        if (!groups.size) list.append(el("div", { className: "dt-empty", textContent: "No colors match." }));

        const order = [...Object.keys(GROUP_LABELS), ...[...groups.keys()].filter((g) => !(g in GROUP_LABELS))];
        for (const group of order) {
            const keys = groups.get(group);
            if (!keys) continue;
            const det = el("details", { open: true }, el("summary", { textContent: `${GROUP_LABELS[group] ?? group} (${keys.length})` }));
            for (const k of keys) {
                det.append(row(k.name, () => getHsl(work, k.key), () => select(k.key), k.key,
                    owner.has(k.key) ? `${k.key} — also part of “${owner.get(k.key)}” on the Main tab` : k.key, () => keyModified(k.key)));
            }
            list.append(det);
        }
        repaintSwatches();
        markActive();
    }

    function markActive() {
        const id = tab === "main" ? selected.main : selected.extended;
        left.querySelectorAll(".dt-item").forEach((b) => b.classList.toggle("active", b.dataset.id === id));
    }

    // ---- right column --------------------------------------------------------
    function select(id) {
        selected[tab] = id;
        edit = null;
        markActive();
        showSelection();
    }

    function showSelection() {
        const c = currentColor();
        const keys = currentKeys();
        const slot = currentSlot();
        const hasShades = !!slot && slotsOf(slot.family).length > 1;
        const shadesAlong = slot?.main && follow && hasShades;
        title.textContent = slot ? slot.label : selected.extended ?? "";
        subtitle.textContent = !c ? "Nothing selected" : shadesAlong
            ? `Moves the whole ${FAMILIES.find((f) => f.id === slot.family).label.toLowerCase()} family (${keys.length} settings)`
            : `${keys.length} setting${keys.length === 1 ? "" : "s"}`;
        subtitle.title = keys.join("\n");
        whereLine.textContent = slot?.where ?? "";
        whereLine.style.display = slot?.where ? "" : "none";
        followRow.style.display = slot?.main && hasShades ? "" : "none";
        canvasBox.style.display = slot?.id === "canvas" ? "" : "none";
        syncCanvasBox();
        syncReset();
        if (c) {
            picker.set(c);
            picker.setWas(c);
        }
    }

    function renderRight() {
        extras.replaceChildren();
        if (tab === "main") extras.append(canvasBox, buildSliders(), buildHarmony());
        else extras.append(el("p", { className: "dt-hint", textContent: "Every color the theme has. Pick one on the left, change it on the right. Changing one here only affects that single setting." }));
    }

    function setTab(next) {
        tab = next;
        for (const [k, b] of Object.entries(tabButtons)) b.classList.toggle("active", k === next);
        if (next === "extended" && !selected.extended) {
            const all = editableKeys(work).map((k) => k.key);
            const first = Object.keys(GROUP_LABELS).map((g) => all.find((k) => k.startsWith(`${g}.`))).find(Boolean);
            selected.extended = first ?? all[0] ?? null;
        }
        edit = null;
        renderLeft();
        renderRight();
        markActive();
        showSelection();
    }

    // ---- actions -------------------------------------------------------------
    async function doSave() {
        try {
            const bg = slotColor(work, slotById("ui")) ?? slotColor(work, slotById("canvas"));
            if (bg && bg.l > 0.5) work.light_theme = true;
            else delete work.light_theme;
            await saveDynamicPalette(app, work);
            original = clone(work);
            restoreId = PALETTE_ID; // the saved palette is what's active now
            previewing = false;
            flash("Saved & applied ✓", "ok");
        } catch (err) {
            console.error("[DynamicTheme] save failed", err);
            flash("Save failed — see console", "err");
        }
    }

    function loadInto(preset) {
        work = clone(preset);
        work.id = PALETTE_ID;
        work.name = PALETTE_NAME;
        base = null;
        baseDirty = true;
        edit = null;
        gridImage = work.colors?.litegraph_base?.BACKGROUND_IMAGE ?? "";
        zeroSliders();
        renderLeft();
        showSelection();
        changed();
    }

    async function doBase(theme) {
        baseMenu.classList.remove("open");
        try {
            setStatus(`Loading ${theme.name}…`);
            const preset = await getBuiltinPreset(app, theme.id);
            baseTheme = { id: theme.id, name: theme.name, preset };
            storeBase(theme.id, theme.name, preset);
            loadInto(preset);
            flash(`Base theme: ${theme.name} — Save & Apply to keep it`, "ok");
        } catch (err) {
            console.error("[DynamicTheme] could not load base theme", err);
            flash(`Could not load ${theme.name}`, "err");
        }
    }

    function doExport() {
        const blob = new Blob([JSON.stringify(work, null, 2)], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const a = el("a", { href: url, download: "dynamic-theme.json" });
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        flash("Exported dynamic-theme.json", "ok");
    }

    async function doImport(file) {
        try {
            const data = JSON.parse(await file.text());
            if (!data || typeof data !== "object" || typeof data.colors !== "object") throw new Error("not a theme file");
            // merge over the current colors, so partial themes keep what they don't mention
            const merged = clone(work);
            for (const [group, entries] of Object.entries(data.colors)) {
                if (!entries || typeof entries !== "object") continue;
                merged.colors[group] = { ...(merged.colors[group] ?? {}), ...entries };
            }
            for (const key of ["light_theme", "stylesheet", "canvas_background_mode"]) {
                if (key in data) merged[key] = data[key];
            }
            loadInto(merged);
            flash(`Imported ${file.name} — Save & Apply to keep it`, "ok");
        } catch (err) {
            console.error("[DynamicTheme] import failed", err);
            flash(`Couldn't import: ${err.message}`, "err");
        }
    }

    async function close() {
        overlay.classList.remove("open");
        if (!previewing) return;
        previewing = false;
        try {
            await restorePalette(app, restoreId); // drops the live preview
        } catch (err) {
            console.error("[DynamicTheme] could not restore theme", err);
        }
    }

    function requestClose() {
        if (isDirty() && !confirm("Close without saving your changes?")) return;
        close();
    }

    return {
        open() {
            if (overlay.classList.contains("open")) return; // already open: don't reload and lose unsaved edits
            const palette = getDynamicPalette(app);
            if (!palette) {
                console.warn("[DynamicTheme] Dynamic palette not created yet.");
                return;
            }
            original = clone(palette);
            work = clone(palette);
            base = null;
            baseDirty = true;
            edit = null;
            selected.main = "ui";
            restoreId = activePaletteId(app);
            previewing = false;
            gridImage = work.colors?.litegraph_base?.BACKGROUND_IMAGE ?? "";
            baseTheme = getStoredBase();
            if (!baseTheme) loadDefaultBase();
            selected.extended = null;
            filter = "";
            delete status.dataset.sticky;
            overlay.classList.add("open");
            try {
                pos = JSON.parse(localStorage.getItem(POS_KEY) ?? "null");
            } catch {
                pos = null;
            }
            applyPos();
            setTab("main");
        },
        close,
    };
}
