# Moss & Tide

A 3D stylized cozy exploration game for the web browser built with Three.js, TypeScript, and Vite.

Roam a quiet, misty 500m × 500m coastal headland as a nimble fox—following windborne scents, visiting a hidden Fox Den, befriending baby fox kits and coastal wildlife, and awakening dormant tide shrines as the tide recedes and the sky shifts from cool morning mist to golden hour.

## Controls

| Action | Input |
| --- | --- |
| Move / Trot | `W A S D` or Arrow Keys |
| Sprint | `Shift` |
| Jump / Pounce | `Space` (tap to jump, hold briefly & release to pounce) |
| Scent Vision | Hold `E` or Right-Click |
| Yip / Bark | `F` or Left-Click |
| Rest / Curl Up | `C` |
| Orbit / Zoom Camera | Mouse Drag / Scroll Wheel |
| Mute / Controls Help | `M` / `H` |

## Run Locally

```bash
npm install
npm run dev
```

## Production Build

```bash
npm run build
npm run preview
```

## GitLab Pages Deployment

This repository includes [`.gitlab-ci.yml`](./.gitlab-ci.yml), which automatically builds and publishes the playable web build to **GitLab Pages** whenever changes are pushed to the default branch.
