<p align="center"><img src="assets/banner.png" alt="ComfyUI Dynamic Theme" width="720"></p>

# ComfyUI Dynamic Theme

A theme for ComfyUI where you choose every color. Pick **Dynamic** in the theme list, click the ⚙ cog next to it, and make the interface yours with a live preview.

## Features

- **Main tab**: the colors that matter, grouped as Canvas, Interface, Accent, Links and Text. Change a main color and its shades follow (or turn that off).
- **Extended tab**: every single color in the theme, searchable.
- **Group sliders**: one slider moves many colors at once (brightness, tint, hue, contrast, text softness, accent vibrancy).
- **Color theory**: recolor the links from your accent color (analogous, complementary, triadic and more).
- **Invert text**: flip all text colors light ↔ dark, handy when turning a dark theme into a light one.
- **Base theme**: pick any stock theme, or one of your own, and modify it.
- **Reset to base**: every color has its own reset button that returns only that setting to the base theme. A dot in the list marks the ones you've changed.
- **Import / Export**: share your theme as a `.json` file.
- **Live preview**: see changes instantly. Nothing is saved until you press **Save & Apply**, and closing without saving restores your theme.
- **Draggable window** with a **Peek** button (hold it to fade the editor and see the app behind it).

## Install

```bash
cd ComfyUI/custom_nodes
git clone https://github.com/m0rtus59/ComfyUI-DynamicTheme
```

Restart ComfyUI and refresh the page.

## Usage

1. Open **Settings → Appearance → Color Palette** and choose **Dynamic**.
2. Click the ⚙ cog next to it.
3. Edit colors, then press **Save & Apply**.

You can also open the editor from the command palette (**Open Dynamic Theme Editor**) or from **Settings → Dynamic Theme**.

The first time it runs, Dynamic starts as a copy of your current theme, which stays untouched.

## Troubleshooting

**The canvas color doesn't change.** ComfyUI ignores the canvas color while a canvas wallpaper is set (*Settings → Appearance → Canvas background image*). Select **Background** in the editor to see what's going on; there's a one-click fix.

---

Made for ComfyUI 0.47.0 (frontend 1.61.13).
