# PFP Flag

Put a flag — or any image — over your profile picture and crop it to a perfect square. Static site, no backend: **all image processing happens in the browser** and nothing is uploaded.

- **Crop** to 1:1 (drag, pinch / scroll to zoom, rotate, flip, square or circle)
- **Flag mode**: 280+ country/region flags plus pride flags; styles: overlay, ring, half, diagonal, banner; opacity, blend modes
- **Custom mode**: overlay any image (PNG with transparency works best) – move, scale, rotate, opacity, corner-badge presets
- Export PNG / JPG / WebP, or copy to clipboard
- Claymorphism UI, light + dark, keyboard and touch friendly
- Terms of Service and Privacy Policy pages included

## Deploy on GitHub Pages

1. Merge to `main`.
2. Repo → **Settings → Pages → Build and deployment → Source: GitHub Actions** (the workflow in `.github/workflows/pages.yml` publishes the site).
   Alternatively choose *Deploy from a branch* → `main` / root.

## Run locally

Must be served over HTTP (flags are loaded with `fetch`):

```sh
python3 -m http.server 8000
```

## Regenerate assets

`tools/build-assets.py <flag-icons dir> <kubai-icons clone>` rebuilds `assets/flags`, `assets/js/flag-data.js` and `assets/js/icons.js`.

## Credits

Icons: [Kubai Icons](https://github.com/kubai087/kubai-icons) (MIT). Flags: [flag-icons](https://github.com/lipis/flag-icons) (MIT). See `THIRD_PARTY_LICENSES.md`.
The Terms and Privacy Policy are plain-language templates, not legal advice — review them for your situation.
