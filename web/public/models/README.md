# Car models

Put each model in its own era folder, with a manifest beside it:

```
web/public/models/
  2022/
    car.glb
    manifest.json
```

`manifest.json`:

```json
{
  "era": "2022",
  "title": "name of the model as published",
  "author": "author name or handle",
  "source_url": "https://...",
  "license": "e.g. CC BY 4.0",
  "license_url": "https://...",
  "allows_derivatives": true,
  "allows_redistribution": true,
  "downloaded": "YYYY-MM-DD",
  "notes": "anything odd about the file"
}
```

Model files in this folder are not git-ignored, so `git add .` picks them up. Do not commit one
until its license is recorded as allowing redistribution. See the main [README](../../../README.md) for what makes a model usable in the tunnel
and how to convert other formats to GLB.
