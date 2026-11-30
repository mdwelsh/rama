import type { Parameter } from '../types.js';
export const parameters: readonly Parameter[] = [
  {
    "id": "gain",
    "name": "Gain",
    "pluginId": "spectrum",
    "min": 0.4,
    "max": 3.0,
    "step": 0.05
  },
  {
    "id": "thickness",
    "name": "Chip width",
    "pluginId": "spectrum",
    "min": 0.4,
    "max": 2.0,
    "step": 0.05
  },
  {
    "id": "size",
    "name": "Size",
    "pluginId": "spectrum",
    "min": 0.55,
    "max": 5.0,
    "step": 0.05
  },
  {
    "id": "glow",
    "name": "Glow",
    "pluginId": "spectrum",
    "min": 0.0,
    "max": 2.0,
    "step": 0.05
  },
  {
    "id": "echo-spacing",
    "name": "Echo spacing",
    "pluginId": "spectrum",
    "min": 0.3,
    "max": 2.0,
    "step": 0.05
  },
  {
    "id": "raster-density",
    "name": "Line density",
    "pluginId": "spectrum",
    "min": 60.0,
    "max": 1200.0,
    "step": 10.0
  },
  {
    "id": "sides",
    "name": "Sides",
    "pluginId": "spectrum",
    "min": 3.0,
    "max": 33.0,
    "step": 1.0
  },
  {
    "id": "eq-bands",
    "name": "EQ bands",
    "pluginId": "spectrum",
    "min": 3.0,
    "max": 96.0,
    "step": 1.0
  },
  {
    "id": "spire-height",
    "name": "Spire height",
    "pluginId": "spectrum",
    "min": 0.0,
    "max": 3.0,
    "step": 0.05
  },
  {
    "id": "history",
    "name": "History",
    "pluginId": "spectrum",
    "min": 2.0,
    "max": 12.0,
    "step": 0.25
  },
  {
    "id": "equalization",
    "name": "Band balance",
    "pluginId": "spectrum",
    "min": 0.0,
    "max": 1.0,
    "step": 0.05
  },
  {
    "id": "twist",
    "name": "Twist",
    "pluginId": "spectrum",
    "min": -2.0,
    "max": 2.0,
    "step": 0.05
  },
  {
    "id": "impact",
    "name": "Impact",
    "pluginId": "spectrum",
    "min": 0.0,
    "max": 2.0,
    "step": 0.05
  }
];
