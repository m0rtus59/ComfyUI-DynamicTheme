import { PALETTE_ID, PALETTE_NAME, getBuiltinPreset, getDynamicPalette, saveDynamicPalette } from "./theme.js";
import { formatColor, hslToRgb } from "./color.js";
import { applyEdit, beginEdit, clone, editableKeys, getHsl } from "./model.js";
import {
    FAMILIES, HARMONIES, SLIDERS, SLOTS, applyHarmony, applySliders, selectionKeys, slotById, slotColor, slotKeys, slotsOf,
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
    const selected = { main: "bg", extended: null };
    let swatches = [];    // {el, color()} repainted whenever colors change
    const sliderInputs = new Map();

    // ---- skeleton ------------------------------------------------------------
    const picker = createPicker({ onChange: onPick });
    const title = el("div", { className: "dt-sel-title" });
    const subtitle = el("div", { className: "dt-sel-sub" });
    const followBox = el("input", { type: "checkbox", checked: true });
    const followRow = el("label", { className: "dt-follow" }, followBox, " Move its shades along");
    followBox.addEventListener("change", () => {
        follow = followBox.checked;
        edit = null;
    });
    const extras = el("div", { className: "dt-extras" });

    const left = el("div", { className: "dt-left" });
    const right = el("div", { className: "dt-right" }, title, subtitle, picker.el, followRow, extras);
    const status = el("div", { className: "dt-status" });

    const tabButtons = {
        main: el("button", { type: "button", className: "dt-tab", textContent: "Main", onclick: () => setTab("main") }),
        extended: el("button", { type: "button", className: "dt-tab", textContent: "Extended", onclick: () => setTab("extended") }),
    };
    const header = el(
        "div",
        { className: "dt-header" },
        el("h2", { textContent: "Dynamic Theme" }),
        el("div", { className: "dt-tabs", role: "tablist" }, tabButtons.main, tabButtons.extended),
        el("button", { type: "button", className: "dt-x", textContent: "✕", title: "Close", onclick: () => requestClose() })
    );

    // reset menu
    const resetMenu = el(
        "div",
        { className: "dt-menu" },
        el("button", { type: "button", textContent: "Default Dark", onclick: () => doReset("dark") }),
        el("button", { type: "button", textContent: "Default Light", onclick: () => doReset("light") })
    );
    const resetBtn = el("button", { type: "button", textContent: "Reset ▾", title: "Reset all colors to a built-in default" });
    resetBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        resetMenu.classList.toggle("open");
    });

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
        el("div", { className: "dt-foot-left" }, el("div", { className: "dt-menuwrap" }, resetBtn, resetMenu),
            el("button", { type: "button", textContent: "Import…", onclick: () => fileInput.click() }),
            el("button", { type: "button", textContent: "Export", onclick: doExport }), fileInput),
        status,
        el("div", { className: "dt-foot-right" }, el("button", { type: "button", textContent: "Close", onclick: () => requestClose() }), saveBtn)
    );

    const panel = el("div", { className: "dyntheme-panel" }, header, el("div", { className: "dt-body" }, left, right), footer);
    const overlay = el("div", { className: "dyntheme-overlay" }, panel);
    document.body.appendChild(overlay);

    overlay.addEventListener("pointerdown", (e) => {
        if (!resetMenu.contains(e.target) && e.target !== resetBtn) resetMenu.classList.remove("open");
        if (e.target === overlay && !isDirty()) close();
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
    const clearFlash = () => delete status.dataset.sticky;

    function flash(text, kind) {
        setStatus(text, kind);
        status.dataset.sticky = "1";
        setTimeout(() => {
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
        for (const s of swatches) s.el.style.background = css(s.color());
        refreshStatus();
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
        repaintSwatches();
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
        repaintSwatches();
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
                        repaintSwatches();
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
    function row(label, colorFn, onclick, id, tip) {
        const sw = el("span", { className: "dt-dot" });
        swatches.push({ el: sw, color: colorFn });
        const btn = el("button", { type: "button", className: "dt-item", dataset: { id }, title: tip ?? label, onclick }, sw, el("span", { textContent: label }));
        return btn;
    }

    function renderLeft() {
        swatches = [];
        left.replaceChildren();

        if (tab === "main") {
            for (const fam of FAMILIES) {
                const slots = slotsOf(fam.id).filter((s) => slotKeys(work, s).length);
                if (!slots.length) continue;
                left.append(el("div", { className: "dt-fam", textContent: fam.label }));
                for (const s of slots) {
                    const b = row(s.label, () => slotColor(work, s), () => select(s.id), s.id,
                        `${slotKeys(work, s).length} setting(s): ${slotKeys(work, s).join(", ")}`);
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
                    owner.has(k.key) ? `${k.key} — also part of “${owner.get(k.key)}” on the Main tab` : k.key));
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
        const shadesAlong = slot?.main && follow;
        title.textContent = slot ? slot.label : selected.extended ?? "";
        subtitle.textContent = !c ? "Nothing selected" : shadesAlong
            ? `Moves the whole ${FAMILIES.find((f) => f.id === slot.family).label.toLowerCase()} family (${keys.length} settings)`
            : `${keys.length} setting${keys.length === 1 ? "" : "s"}`;
        subtitle.title = keys.join("\n");
        followRow.style.display = slot?.main ? "" : "none";
        if (c) {
            picker.set(c);
            picker.setWas(c);
        }
    }

    function renderRight() {
        extras.replaceChildren();
        if (tab === "main") extras.append(buildSliders(), buildHarmony());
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
            const bg = slotColor(work, slotById("bg")) ?? slotColor(work, slotById("canvas"));
            if (bg && bg.l > 0.5) work.light_theme = true;
            else delete work.light_theme;
            await saveDynamicPalette(app, work);
            original = clone(work);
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
        zeroSliders();
        renderLeft();
        showSelection();
    }

    async function doReset(which) {
        resetMenu.classList.remove("open");
        try {
            setStatus("Loading default…");
            loadInto(await getBuiltinPreset(app, which));
            flash(`Reset to default ${which} — Save & Apply to keep it`, "ok");
        } catch (err) {
            console.error("[DynamicTheme] reset failed", err);
            flash("Could not load the default palette", "err");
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

    function close() {
        overlay.classList.remove("open");
    }

    function requestClose() {
        if (isDirty() && !confirm("Close without saving your changes?")) return;
        close();
    }

    return {
        open() {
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
            selected.main = "bg";
            selected.extended = null;
            filter = "";
            delete status.dataset.sticky;
            overlay.classList.add("open");
            setTab("main");
        },
        close,
    };
}
