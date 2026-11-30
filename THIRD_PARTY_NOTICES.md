# Rama sea wave model


The wave model in Slowness's `ocean-shader.js`, adapted here, derives from **Seascape** by
**Alexander Alekseev (TDM), 2014**, which is also the sea implementation credited
in stilltravelling's **Imposter Syndrome**, the requested visual reference:
https://www.shadertoy.com/view/cdlyWr

Original wave shader and author-maintained source:
https://www.shadertoy.com/view/Ms2SD1
https://github.com/tdmaav/shadertoy/blob/6503cb9a0d379777615303b1e7e03681e113bc70/Seascape.shader

Reference inspected through this source mirror:
https://github.com/SimonAmable/awwwardedui/blob/dd0656f08c2a7c46f09c4b626d6d23b4a340cb1a/registry/components/imposter-syndrome-shader-source.ts

The original and adapted ocean shader are licensed under **Creative Commons
Attribution-NonCommercial-ShareAlike 3.0 Unported**:
https://creativecommons.org/licenses/by-nc-sa/3.0/

Contact the original author for other licensing options: tdmaav@gmail.com.

Changes include world-space sea level, bounded tracing, filtering of distant
waves, playback speed control, scene lighting and sky reflections, and reflected
laser edges. The standalone sky, camera, and postprocessing are omitted.



Rama adapts the octave and layered height functions from Slowness into
`ramaOceanOctave` / `ramaOceanHeight` in `src/plugins/shared/cylinder-shaders.ts`. These adapted
wave functions remain under CC BY-NC-SA 3.0. Changes: Cartesian sampling around
a cylinder, calm three-octave waves, 120 m horizontal/30 m vertical wave units,
reduced noise warp/amplitude/choppiness and playback speed, pixel-filtered
normal sampling and local trench-light reflections. Slowness's planar tracing,
sky, sun, lasers and camera are not included.


# Science Gothic logo font

`public/fonts/science-gothic-bold.ttf` is the unmodified Science Gothic Bold
static font from the Google Fonts-commissioned Science Gothic project:
https://github.com/googlefonts/science-gothic/blob/main/fonts/static/Instances/ScienceGothic-Bd.ttf

Font copyright: 2025 The Science Gothic Project Authors
(https://github.com/googlefonts/science-gothic).

Upstream Git blob SHA: `c59aa3f20284de886e502ef2123601b6e8185378`.
Copyright and SIL Open Font License 1.1 are included in
`public/fonts/ScienceGothic-OFL.txt`. This font is served locally for offline use.

# Slowness landscapes and Death Process text fonts

The seven landscape plugins retain Slowness's adapted aurora and full planar ocean
renderers in `src/plugins/landscape/aurora-shader.ts` and `ocean-shader.ts`.
The aurora is adapted from **Auroras** by **nimitz (2017, @stormoid)**:
https://www.shadertoy.com/view/XtGGRt (source mirror:
https://github.com/ownself/wewa/blob/main/shaders/auroras.shader).
The ocean derives from Alexander Alekseev's **Seascape**, credited above.
Both adaptations remain under **CC BY-NC-SA 3.0 Unported**:
https://creativecommons.org/licenses/by-nc-sa/3.0/.
Changes here move the existing playback, environment, terrain-cache and lighting
integration into Rama plugins with project parameters and shared framebuffer
handling. Their retained original source headers include the upstream credits.

The Text plugin retains Slowness/Death Process's laser and text-effect code.
It now loads the user's selected family from Google Fonts and derives contours
from browser-rendered glyph masks. The old bundled gzip outline datasets have
been removed. Original notices for the eleven former outline fonts remain in
`public/plugin-assets/text/FONT_LICENSE.txt` for attribution history. Downloaded
fonts retain the individual licenses supplied by their Google Fonts authors.

# Google Fonts picker

The Text font browser uses **react-fontpicker-ts** by ae9is, under the **MIT license**:
https://github.com/ae9is/react-fontpicker
The dependency supplies its own license and font-preview assets when installed.
