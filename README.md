# Pen Plotter Studio

Turn drawings, photos, text and generative art into G-code for a DIY pen plotter running Marlin. It runs entirely in your browser: nothing to install, no account, and your files never leave your computer.

![Pen Plotter Studio with a drawing on the plotter bed](docs/main.png)

**Languages:** English, Nederlands, Deutsch, Français, Español. The app follows your browser language, and you can change it under **Settings > Language**.

## Features

- **Draw** lines, rectangles, circles and freehand shapes at exact sizes in millimetres
- **Import** PNG, JPG and SVG, with 14 ways to turn an image into lines
- **Write** with single-line plotter fonts, or scan your own handwriting and use it as a font
- **Generate art** with 15 generators, including flow fields, mazes, spirographs and circle packing
- **Several colours:** give every object its own pen, or split a coloured SVG or photo over your pens. You get one G-code file per colour, or one file that pauses for each swap
- **Sharp corners:** stop or lift the pen at every corner, with a built-in test sheet to compare
- **Preview** every pen movement before you plot, with zoom, simulation and a time estimate
- **Play a tune** on the stepper motors when the drawing is finished

![Generative art studio](docs/art.png)

## Get started

1. On this page, click **Code > Download ZIP** and unzip it.
2. Open `index.html` in Chrome, Edge, Firefox or Brave.
3. Under **Settings**, fill in your bed size, home position and pen angles.
4. Put something on the bed and click **Download G-code**.
5. Copy the file to your plotter's SD card, or send it with your usual G-code program.

### Before your first plot

The default values belong to one specific plotter and may not suit yours. Wrong values can make the head run into the frame.

- Check **Bed and paper**, **Home and axes** and **Pen** first.
- Use **Testing > Pen height** and **Testing > Trace the frame** before a real drawing.
- Stay next to the plotter and keep your hand near the power switch.

<img src="docs/settings.png" alt="The settings folders, with the language choice open" width="300">

### Plot in several colours

1. Switch on **Settings > Colours** and set the pens you have, light colours first.
2. Pick a colour before you draw, or click an object and choose its colour.
3. Click **Download**. You get a numbered file for each colour.
4. Plot file 1, swap the pen without moving the head, then plot file 2, and so on. Do not switch the plotter off in between.

You can also choose one file that pauses for each swap. Run **Download pause test** first, because not every screen pauses properly.

## What your plotter needs

- Marlin firmware
- A servo that lifts the pen, controlled with `M280`
- X and Y axes set up in millimetres

The app also uses `M400`, `G92`, `M84` and `M282`. The last three can be switched off in the settings.

## Set your own defaults

Settings you change in the app are saved in your browser. To give your own copy different defaults, edit [`config.js`](config.js). The app can also make that file for you: **Settings > Saving and backup > Download my config.js**.

## Host it yourself

It is a static website, so any web server works. Upload the whole folder.

- **GitHub Pages:** in your copy of the project, open **Settings > Pages**, choose **Deploy from a branch**, then `main` and `/ (root)`.
- **One single file:** run `node tools/build-standalone.mjs`. This makes `dist/pen-plotter-studio.html` with everything inside.

## Contributing

Ideas, bug reports, translations and code are welcome. [CONTRIBUTING.md](CONTRIBUTING.md) explains how, including how to fix a translation without installing anything.

| Folder or file | What is in it |
|---|---|
| `index.html` | The page itself |
| `config.js` | Default settings |
| `css/` | Colours and layout |
| `js/` | The app, split by subject |
| `lang/` | One file per language |
| `tools/` | Check the translations, build the single file |

## License

[MIT](LICENSE). You may use, change and share it, as long as you keep the license text.
