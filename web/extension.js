import { app } from "../../scripts/app.js";
import { PALETTE_NAME, ensureDynamicPalette } from "./theme.js";
import { createEditor } from "./editor.js";

let editor = null;
const openEditor = () => editor?.open();

// ---- the cog inside the theme dropdown -------------------------------------
// ComfyUI has no API for decorating the theme list (it's a core Vue/reka-ui
// <Select>), so we watch for the dropdown's options and add the cog ourselves.

function addCog(option) {
    if (option.dataset.dyntheme) return;
    // the label is the first <span>; the rest is the checkmark indicator
    const label = (option.querySelector("span") ?? option).textContent.trim();
    if (label !== PALETTE_NAME) return;
    option.dataset.dyntheme = "1";

    const cog = document.createElement("button");
    cog.type = "button";
    cog.className = "dyntheme-cog";
    cog.textContent = "⚙";
    cog.title = "Edit Dynamic theme colors";
    cog.setAttribute("aria-label", "Edit Dynamic theme colors");

    // The option selects itself on pointerup/click, so swallow those here.
    for (const type of ["pointerdown", "pointerup", "mousedown", "mouseup"]) {
        cog.addEventListener(type, (e) => {
            e.stopPropagation();
        });
    }
    cog.addEventListener("click", (e) => {
        e.stopPropagation();
        e.preventDefault();
        // Close the dropdown, then the Settings dialog (it would hide the canvas
        // while you watch the live preview), then open the editor.
        const esc = (target) =>
            target.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
        esc(option.closest('[role="listbox"]') ?? document);
        setTimeout(() => esc(document), 60);
        setTimeout(openEditor, 140);
    });

    // put it before the checkmark indicator (last child of the option)
    option.insertBefore(cog, option.lastElementChild);
}

function scan(node) {
    if (node.nodeType !== 1) return;
    if (node.matches?.('[role="option"]')) addCog(node);
    node.querySelectorAll?.('[role="option"]').forEach(addCog);
}

function watchDropdowns() {
    new MutationObserver((mutations) => {
        for (const m of mutations) m.addedNodes.forEach(scan);
    }).observe(document.body, { childList: true, subtree: true });
}

// ---- extension -------------------------------------------------------------

app.registerExtension({
    name: "Comfy.DynamicTheme",

    // always-available fallbacks (command palette + settings panel)
    commands: [
        {
            id: "DynamicTheme.OpenEditor",
            label: "Open Dynamic Theme Editor",
            icon: "pi pi-palette",
            function: openEditor,
        },
    ],

    settings: [
        {
            id: "DynamicTheme.OpenEditor",
            name: "Dynamic Theme",
            category: ["Dynamic Theme", "Editor", "Open"],
            // "button" isn't a real setting type; a function returns custom DOM
            type: () => {
                const btn = document.createElement("button");
                btn.textContent = "Open editor";
                btn.onclick = openEditor;
                return btn;
            },
            defaultValue: null,
        },
    ],

    async setup() {
        editor = createEditor(app);
        await ensureDynamicPalette(app);
        watchDropdowns();
        console.info("[DynamicTheme] ready");
    },
});
