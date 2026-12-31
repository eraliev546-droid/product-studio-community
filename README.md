# Product Studio Community

A browser-local photo and short-video editor for small merchants and independent makers. The community edition is derived from a real private studio project, but contains no retailer data, storefront photos, account configuration, or credentials. No login or paid API is required.

## Features
- Non-destructive product background masks, white canvas, soft remove/restore brush, precision zoom and undo.
- Photo brightness, contrast, saturation, detail enhancement, noise reduction and comparison.
- Separate captions with user-verified specifications.
- Square, portrait and landscape frame presets; JPG, PNG, browser-supported WebP, PDF, TIFF, BMP and ZIP export.
- Short-video assembly, trim, timed captions, color adjustment, transitions and browser-supported MP4/WebM export.
- Local project storage with IndexedDB. Source files remain on the device.
- Synthetic photo and video demonstrations, without real product imagery or music.

## Run
No build dependencies. Serve the repository over localhost with a static web server.

```sh
python3 -m http.server 8000
```

Open http://localhost:8000/ using a current browser. For installing as a web app, use a browser and secure origin that support service workers and the app manifest. Compatibility varies by browser/device.

## Quality and limitations
This is an initial community release, not a Photoshop or Premiere replacement. Gradient-aware masking is heuristic and can remove small parts of a subject by mistake. **Always compare the entire object to the original at high zoom; restore lost details before export.** If the mask is uncertain, preserve the subject rather than over-cutting. The editor does not invent missing resolution or product details. Video codec availability and export support depend on browser and operating system. No marketplace acceptance is guaranteed.

## Contributing
Report reproducible failures through repository issues. Describe browser/device, source dimensions, expected result and actual result. Do not upload private customer or commercial materials; use synthetic or authorized examples. Bug fixes and tests are welcome.

## Maintenance roadmap
- Improve edge preservation, especially shiny metal, soft shadows and light-on-light boundaries.
- Add regression tests using public-domain/synthetic images.
- Improve selection and retouch ergonomics and high-resolution mobile performance.
- Validate export behavior across Chromium, Firefox and Safari.
- Document release notes and maintain issues honestly as users report them.

## License
MIT (see LICENSE).
