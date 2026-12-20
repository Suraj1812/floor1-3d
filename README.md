# Floor 1

An interactive first-floor walkthrough by **Suraj Rajput**, built with Three.js. Start in the 12 × 12 ft bedroom, explore the workspace, then walk through the passage to the stairs, bathroom, front lounge and balcony.

## Run locally

Use Node.js 20 or newer. The app has no runtime package or API key requirements.

```sh
npm run check
npm run dev
```

Open [localhost on port 4173](http://127.0.0.1:4173). The dev command builds the static site and starts a server. Run `npm run build` again after editing the source, then refresh the page. The server can keep running.

## Explore

| Control | Action |
| --- | --- |
| W / S or up / down | Walk forward or backward |
| A / D or left / right | Turn |
| Drag | Look around or orbit a seated character |
| Scroll or pinch | Zoom |
| Click or tap an object | Show available actions |
| E | Select the object in the center or run the first action |
| V or the person icon | Switch between first and third person |
| Escape | Close an action or get up |

On touchscreens, tap an arrow to take a step or hold it to keep moving. The view menu includes the wardrobe mirror, workspace, bed, sofas, stairs, bathroom, balcony and floor plan.

Select the gaming chair and choose **Sit down** to pull it out, turn and roll up to the desk. Both sofas have seated views with a TV control. Choose **Lie down** on the bed to sit on the edge, swing your legs up and settle under the duvet. Use the bottom button to stand again.

The sun and moon switch the lighting. Room settings include an optional five-minute day and night cycle, fan controls, cove lighting, desk power, front TV, bed and sofa colors, zoom and TV tilt. Preferences are saved in the current browser.

## How it works

- The loading screen waits for the bundled character, artwork, wood, plaster, stone and front TV video. The renderer uploads textures, compiles shaders and warms the reflections before enabling controls.
- The bearded character is scaled to 6 ft 2 in. The animated skeleton is shared between the main view and the wardrobe and vanity mirrors. The app uses the bundled character without loading a personal photo.
- The bedroom features a connected L-shaped sectional, neutral bedding, a fitted wardrobe, an anime gallery wall and an off-white ceiling with cove lighting. The desk has a curved monitor, laptop, wall-mounted screen, mechanical keyboard, mouse and PC tower.
- The front TV plays a muted local nature clip. Playback pauses when leaving the lounge or hiding the tab. The workspace displays use separate rendered desktops.
- The model assumes a 12 ft width, a 14 ft passage and service area, a 12 ft front room and a 4 ft balcony. Dimensions and movements are approximate. The stair flights are modeled without furnished interiors on other floors.

## Build and deploy

```sh
npm run build
npm run preview
```

The static output is in `dist/`. The Vercel configuration sets the build command and output directory. The browser loads all required assets from the site itself.

## Source

- [Walkthrough, bedroom and interactions](src/app.js)
- [Stairs, bath, front room and balcony](src/floor-extension.js)
- [Character animation](src/resident.js)
- [Asset loading](src/loader.js), [geometry and materials](src/rendering.js) and [lighting](src/lighting.js)
- [Controls](src/room-markup.html), [styles](src/site.css), [sound](src/sound.js) and [preferences](src/state.js)

See [asset credits](assets/ATTRIBUTION.md) for the character, materials and video. Three.js 0.160.1, its adapted GLTF loader and the planar reflector are bundled under the [MIT license](vendor/THREE-LICENSE.txt). The supplied anime artwork belongs to its respective rights holders.
