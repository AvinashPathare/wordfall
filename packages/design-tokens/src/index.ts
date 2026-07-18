// GENERATED FILE — do not hand-edit. Source: tokens.json. Regenerate with
// `pnpm --filter @wordfall/design-tokens generate` (build.ts).

export const tokens = {
  "color": {
    "night": "#20132B",
    "panel": "#2E1D3D",
    "ink": "#F4ECFF",
    "gold": "#FFB627",
    "correct": "#4ADE80",
    "wrong": "#F0587B"
  },
  "font": {
    "fredoka": {
      "family": "Fredoka",
      "weights": [
        500,
        600,
        700
      ]
    },
    "inter": {
      "family": "Inter",
      "weights": [
        400,
        500,
        600
      ]
    }
  },
  "motion": {
    "reveal": 180,
    "keypress": 90,
    "keypressScale": 0.92,
    "stroke": 500,
    "overlayDelay": 550,
    "transitionMax": 300
  }
} as const;

export type Tokens = typeof tokens;

export { contrastRatio } from './contrast';
