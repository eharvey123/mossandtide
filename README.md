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
| Yip / Bark & Kit Parade | `F` or Left-Click |
| Dig / Carry / Place Den Treasure | `G` |
| Playful Tail-Chase Spin | `Q` |
| Rest / Curl Up (Stretch on wake!) | `C` |
| Orbit / Zoom Camera | Mouse Drag / Scroll Wheel (or 1-finger drag / 2-finger pinch on touch) |
| Mute / Controls Help | `M` / `H` |

On phones and tablets, an on-screen analog joystick (push to the outer ring to sprint) and touch action buttons (`Jump`, `Yip`, `Scent`, `Dig`, `Rest`, `Spin`) appear automatically.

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

## GitHub Pages Deployment

This repository includes [`.github/workflows/deploy.yml`](./.github/workflows/deploy.yml), which automatically builds and publishes the playable web game to **GitHub Pages** whenever changes are pushed to `main`.

To enable hosting after pushing to GitHub:
1. Open your repository **Settings → Pages**.
2. Under **Build and deployment → Source**, choose **GitHub Actions**.
3. Your live game URL will appear at `https://<your-username>.github.io/<repo-name>/`.
