# Contributing

Thanks for helping! You do not need to be a programmer: a clear bug report or a better translation is just as useful.

## Report a problem or share an idea

Open an [issue](../../issues) and pick a template. For a problem, tell us what you did, what you expected and what happened. A photo of the plot or a screenshot helps a lot.

## Change something

You can do small changes on the GitHub website:

1. Open the file and click the pencil. GitHub makes your own copy of the project (a fork).
2. Make your change and click **Commit changes**.
3. Click **Create pull request** and describe what you changed.

Your change is reviewed before it becomes part of the project.

For bigger changes, open an issue first so we can agree on the idea.

## Translations

Each language is one file in `lang/`. The left side is the original Dutch text and stays as it is. The right side is the translation:

```js
"Scherpe hoeken": "Sharp corners",
"{} noten": "{} notes",
```

`{}` is a number and `{*}` is a name or word. Keep the same number of them, in the same order.

**Add a language**

1. Copy `lang/en.js` to a new file, for example `lang/it.js`.
2. Change `'en', 'English'` to `'it', 'Italiano'` and translate the right side.
3. Add `<script src="lang/it.js"></script>` below the other languages in `index.html`.

To see which texts have no translation yet, use the app for a while, then type `PlotterLang.missing` in the browser console.

## Code

- Plain HTML, CSS and JavaScript. There are no packages and there is no build step: edit a file and reload the page.
- The scripts share one global scope and load in the order listed in `index.html`.
- Texts in the code are in Dutch, because they are the keys for the translations. When you add a text, also add it to `lang/en.js`.
- Many comments are still in Dutch. New comments in English are welcome, and so is translating old ones.

Before you send a change:

```
node tools/check.mjs
```

If you change the G-code output, say whether you tested it on a real plotter, and with which settings.

## Be kind

Be patient and friendly. Everyone starts somewhere.
