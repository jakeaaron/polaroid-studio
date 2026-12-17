# Polaroid Print Studio

A mobile-first, browser-only photo editor for Letter-size (8.5 × 11 in) print sheets. Photos stay on your device. The exported PDF is sized to Letter and composed at 300 DPI for printing at **100% / Actual Size**.

## Features

- Select multiple photos from a phone or computer.
- Apply bundled film-stock `.cube` 3D LUTs or load a custom LUT.
- Compare each film LUT on the first selected photo, then choose a look to apply.
- Adjust the selected film LUT intensity from 0% (original) to 100% (full LUT).
- Choose 1, 2, 4, 6, or 9 prints per sheet, with or without a Polaroid border.
- Reposition each photo's crop independently and preview the result on the print sheet.
- Choose which available EXIF details appear in captions, and add an optional custom caption to each photo.
- Set caption font, color, and placement in the white margin or over the image, with a live style sample.
- Export multi-sheet PDFs or 300-DPI PNG sheets (bundled in a ZIP).
- Share the PDF from supported mobile browsers, including to HP Smart.
- Crop ticks are drawn in the waste area outside each card, with a `TOP ↑` alignment label.
- On desktop, keep settings, print sheet, and a photo filmstrip side by side; on mobile, the filmstrip scrolls along the bottom.

## Run locally

Serve this directory over HTTP (the preset manifest and included LUT files are fetched by the browser). For example:

```sh
python3 -m http.server 8000
```

Then open `http://localhost:8000`. EXIF reading and PDF export load their libraries from jsDelivr and require an internet connection. If either library cannot load, the app reports the error; PNG export does not depend on either library.

## Film LUT presets

The film simulation menu applies actual `.cube` LUT files—there are no CSS-based
film-look presets. It includes 22 film simulations from two GitHub collections,
listed in `presets/manifest.json`;
their sources and license notices are recorded in
[`presets/ATTRIBUTION.md`](presets/ATTRIBUTION.md). Film-stock names are
trademarks of their owners; these are unofficial interpretations, not endorsed
by the manufacturers.

To add another 3D LUT, place its file in `presets/` and add a title and filename:

```json
[
  { "title": "My film LUT", "file": "my-film.cube" }
]
```

Alternatively, load a `.cube` file directly from the device. LUTs must declare
`LUT_3D_SIZE` from 2 to 64 and contain the corresponding number of RGB triplets
in the standard red-fastest order.

## Offline use

After the first online visit, a service worker caches the app, the film LUTs, and the pinned EXIF/PDF libraries, so it works offline and can be added to a phone's home screen. When you ship changes, bump `CACHE` in `sw.js`.

## License

App code is MIT licensed (see [`LICENSE`](LICENSE)). Bundled LUTs keep their own licenses; see [`presets/ATTRIBUTION.md`](presets/ATTRIBUTION.md).

## Publish with GitHub Pages

This is a static site and needs no build step. In the repository, open **Settings → Pages**, choose **Deploy from a branch**, then select the `main` branch and `/(root)` folder. After saving, GitHub Pages will publish the site from that branch.

For the HP Color LaserJet Pro M452dn workflow, use Letter paper and print the exported PDF at **100% / Actual Size**. The printer's tray and paper settings should match the stock being used.
