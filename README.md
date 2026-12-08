<p align="center"><img src="assets/banner.png" alt="ComfyUI Dynamic Theme" width="720"></p>

# ComfyUI Dynamic Theme

Adds a **Dynamic** theme to ComfyUI and a full color editor for it. Open the theme list, click the ⚙ cog next to **Dynamic**, and tweak every color of the interface with live preview.

## Features

- **Main tab**: the colors that matter, grouped as Canvas, Interface, Accent and Text. Each family has a main color and its shades; moving the main color carries the shades along (you can turn that off).
- **Extended tab**: every single color in the theme, searchable.
- **One picker for everything**: pick an entry on the left, set its color on the right.
- **Group sliders**: one slider moves many colors at once (interface brightness / tint / hue, canvas brightness, contrast, text softness, accent vibrancy and hue).
- **Color theory**: recolor the link colors from the accent hue (monochrome, analogous, complementary, split-complementary, triadic).
- **Invert text**: flip all text colors light ↔ dark, handy when you turn a dark theme into a light one.
- **Start from…**: use any stock theme (or one of your own) as the base.
- **Import / Export**: share your theme as a `.json` file.
- **Live preview**: changes show on the page immediately. Nothing is saved until you press **Save & Apply**, and closing without saving restores your real theme.
- **Draggable window** with a **Peek** button (hold it to fade the editor and see the app behind it). Double-click the title bar to dock it again.
- **Canvas checks**: if the canvas color doesn't seem to do anything, the editor tells you why (see below).

## Install

```bash
cd ComfyUI/custom_nodes
git clone https://github.com/m0rtus59/ComfyUI-DynamicTheme
```

Restart ComfyUI and refresh the page. No Python dependencies.

## Usage

1. Open **Settings → Appearance → Color Palette** and choose **Dynamic**.
2. Click the ⚙ cog next to it. The settings dialog closes and the editor opens.
3. Edit colors, then press **Save & Apply**.

Other ways to open the editor: the command palette (**Open Dynamic Theme Editor**) or **Settings → Dynamic Theme → Open editor**.

The first time it runs, Dynamic is created as a copy of whatever theme you had active. Your active theme is left alone.

## Troubleshooting

**Changing the canvas background does nothing.** The canvas color is ignored while a canvas wallpaper is active. Select **Background** under Canvas in the editor: the checks below the picker show whether a wallpaper is set in *Settings → Appearance → Canvas background image* (with a one-click **Remove it**), whether the palette itself draws its image as a wallpaper, or whether another extension paints the canvas. While the canvas is transparent, you see the **Panels & menus** color behind it.

**"Cards & legacy panels" barely changes anything.** ComfyUI itself rarely uses that color. Most native surfaces (settings sidebar, panels, buttons) use **Sidebars & buttons**. Each entry in the editor has a line explaining what it styles.

## Notes

- Developed against ComfyUI 0.47.0 / ComfyUI_frontend 1.61.13.
- ComfyUI has no official hook for decorating the theme list, so the cog is injected into the dropdown. A future frontend update could break it; the command and the Settings button keep working regardless.
- Live preview mirrors how ComfyUI applies a theme for plain color keys. Anything it doesn't cover appears on **Save & Apply**.
