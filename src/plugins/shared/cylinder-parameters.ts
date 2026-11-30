import type { Parameter } from '../types.js';
export const parameters: readonly Parameter[] = [
  {
    "id": "cyl-reflectivity",
    "name": "Reflectivity",
    "pluginId": "cylinder",
    "min": 0.0,
    "max": 1.0,
    "step": 0.05
  },
  {
    "id": "cyl-whiteness",
    "name": "Whiteness",
    "pluginId": "cylinder",
    "min": 0.0,
    "max": 1.0,
    "step": 0.01
  },
  {
    "id": "cyl-roughness",
    "name": "Roughness",
    "pluginId": "cylinder",
    "min": 0.0,
    "max": 1.0,
    "step": 0
  },
  {
    "id": "cyl-rama-columns",
    "name": "Block columns",
    "pluginId": "cylinder",
    "min": 8.0,
    "max": 512.0,
    "step": 1.0
  },
  {
    "id": "cyl-rama-rings",
    "name": "Block rings",
    "pluginId": "cylinder",
    "min": 4.0,
    "max": 384.0,
    "step": 1.0
  },
  {
    "id": "cyl-rama-trench",
    "name": "Alley width",
    "pluginId": "cylinder",
    "min": 0.05,
    "max": 0.6,
    "step": 0.01
  },
  {
    "id": "cyl-rama-alley-glow",
    "name": "Alley glow",
    "pluginId": "cylinder",
    "min": 0.0,
    "max": 2.0,
    "step": 0.01
  },
  {
    "id": "cyl-rama-edge-glow",
    "name": "Building edge glow",
    "pluginId": "cylinder",
    "min": 0.0,
    "max": 2.0,
    "step": 0.01
  },
  {
    "id": "cyl-rama-spike-glow",
    "name": "Spike blue glow",
    "pluginId": "cylinder",
    "min": 0.0,
    "max": 3.0,
    "step": 0.01
  },
  {
    "id": "cyl-rama-building-coverage",
    "name": "Building coverage",
    "pluginId": "cylinder",
    "min": 0.0,
    "max": 1.0,
    "step": 0.01
  },
  {
    "id": "cyl-rama-height",
    "name": "Block height",
    "pluginId": "cylinder",
    "min": 0.0,
    "max": 5000.0,
    "step": 10.0
  },
  {
    "id": "cyl-rama-height-variation",
    "name": "Height variation",
    "pluginId": "cylinder",
    "min": 0.0,
    "max": 1.0,
    "step": 0.01
  },
  {
    "id": "cyl-rama-reflectivity",
    "name": "Block reflectance",
    "pluginId": "cylinder",
    "min": 0.0,
    "max": 1.0,
    "step": 0.01
  },
  {
    "id": "cyl-rama-diffusion",
    "name": "Inner surface diffusion",
    "pluginId": "cylinder",
    "min": 0.0,
    "max": 1.0,
    "step": 0.01
  },
  {
    "id": "cyl-rama-haze",
    "name": "Atmospheric haze",
    "pluginId": "cylinder",
    "min": 0.0,
    "max": 1.0,
    "step": 0.01
  },
  {
    "id": "cyl-rama-rayleigh",
    "name": "Rayleigh scattering",
    "pluginId": "cylinder",
    "min": 0.0,
    "max": 4.0,
    "step": 0.01
  },
  {
    "id": "cyl-rama-air-diffusion",
    "name": "Atmospheric diffusion",
    "pluginId": "cylinder",
    "min": 0.0,
    "max": 1.0,
    "step": 0.01
  },
  {
    "id": "cyl-rama-cloud-sparsity",
    "name": "Cloud sparsity",
    "pluginId": "cylinder",
    "min": 0.0,
    "max": 1.0,
    "step": 0.01
  },
  {
    "id": "cyl-rama-cloud-opacity",
    "name": "Cloud opacity",
    "pluginId": "cylinder",
    "min": 0.0,
    "max": 1.0,
    "step": 0.01
  },
  {
    "id": "cyl-rama-light",
    "name": "Trench lights",
    "pluginId": "cylinder",
    "min": 0.0,
    "max": 3.0,
    "step": 0.05
  },
  {
    "id": "cyl-outline-brightness",
    "name": "Outline brightness",
    "pluginId": "cylinder",
    "min": 0.0,
    "max": 2.0,
    "step": 0.01
  },
  {
    "id": "cyl-outline-diffusion",
    "name": "Outline diffusion",
    "pluginId": "cylinder",
    "min": 0.5,
    "max": 30.0,
    "step": 0.5
  },
  {
    "id": "cyl-camera-zoom",
    "name": "Zoom",
    "pluginId": "cylinder",
    "min": 0.01,
    "max": 4.0,
    "step": 0.01
  },
  {
    "id": "cyl-camera-move-speed",
    "name": "Move speed",
    "pluginId": "cylinder",
    "min": 50.0,
    "max": 5000.0,
    "step": 50.0
  },
  {
    "id": "cyl-camera-fov",
    "name": "FOV",
    "pluginId": "cylinder",
    "min": 20.0,
    "max": 140.0,
    "step": 1.0
  },
  {
    "id": "cyl-camera-roll",
    "name": "Camera up",
    "pluginId": "cylinder",
    "min": 0.0,
    "max": 360.0,
    "step": 0
  },
  {
    "id": "cyl-inside-orbit-speed",
    "name": "Inside orbit speed",
    "pluginId": "cylinder",
    "min": -30.0,
    "max": 30.0,
    "step": 0.1
  },
  {
    "id": "cyl-orbit",
    "name": "Orbit",
    "pluginId": "cylinder",
    "min": -30.0,
    "max": 30.0,
    "step": 0.5
  },
  {
    "id": "cyl-star-distance",
    "name": "Star distance",
    "pluginId": "cylinder",
    "min": 20.0,
    "max": 2000.0,
    "step": 10.0
  },
  {
    "id": "cyl-star-density",
    "name": "Star density",
    "pluginId": "cylinder",
    "min": 0.05,
    "max": 1.0,
    "step": 0.05
  },
  {
    "id": "cyl-star-brightness",
    "name": "Star brightness",
    "pluginId": "cylinder",
    "min": 0.0,
    "max": 3.0,
    "step": 0.05
  },
  {
    "id": "cyl-star-glow",
    "name": "Star glow",
    "pluginId": "cylinder",
    "min": 0.0,
    "max": 2.0,
    "step": 0.05
  },
  {
    "id": "cyl-star-coloration",
    "name": "Star coloration",
    "pluginId": "cylinder",
    "min": 0.0,
    "max": 1.0,
    "step": 0.05
  },
  {
    "id": "cyl-speed",
    "name": "Rotation",
    "pluginId": "cylinder",
    "min": -30.0,
    "max": 30.0,
    "step": 0.5
  },
  {
    "id": "cyl-x",
    "name": "X position",
    "pluginId": "cylinder",
    "min": -2.5,
    "max": 2.5,
    "step": 0.05
  },
  {
    "id": "cyl-y",
    "name": "Y position",
    "pluginId": "cylinder",
    "min": -2.5,
    "max": 2.5,
    "step": 0.05
  },
  {
    "id": "cyl-z",
    "name": "Z position",
    "pluginId": "cylinder",
    "min": -3.0,
    "max": 1.5,
    "step": 0.05
  },
  {
    "id": "cyl-flow",
    "name": "Surface flow",
    "pluginId": "cylinder",
    "min": -2.0,
    "max": 2.0,
    "step": 0.05
  },
  {
    "id": "cyl-columns",
    "name": "Mesh columns",
    "pluginId": "cylinder",
    "min": 8.0,
    "max": 64.0,
    "step": 1.0
  },
  {
    "id": "cyl-rings",
    "name": "Mesh rings",
    "pluginId": "cylinder",
    "min": 4.0,
    "max": 48.0,
    "step": 1.0
  },
  {
    "id": "cyl-glow",
    "name": "Glow",
    "pluginId": "cylinder",
    "min": 0.0,
    "max": 2.0,
    "step": 0.05
  }
];
