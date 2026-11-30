import { ZoneInfo } from '../world/terrain';

export class HudController {
  private readonly titleOverlay = document.getElementById('title-overlay')!;
  private readonly startBtn = document.getElementById('start-btn')!;
  private readonly hud = document.getElementById('hud')!;
  private readonly shrineDots = Array.from(document.querySelectorAll<HTMLElement>('.shrine-dot'));
  private readonly shrineLabel = document.getElementById('shrine-label')!;
  private readonly treasureLabel = document.getElementById('treasure-label')!;
  private readonly zoneBanner = document.getElementById('zone-banner')!;
  private readonly zoneName = document.getElementById('zone-name')!;
  private readonly zoneSub = document.getElementById('zone-sub')!;
  private readonly toast = document.getElementById('toast')!;
  private readonly promptPill = document.getElementById('prompt-pill')!;
  private readonly controlsPanel = document.getElementById('controls-panel')!;
  private readonly muteBtn = document.getElementById('mute-btn')!;
  private readonly muteIcon = document.getElementById('mute-icon')!;
  private readonly helpBtn = document.getElementById('help-btn')!;

  private zoneTimer: number | null = null;
  private toastTimer: number | null = null;

  constructor(
    onStart: () => void,
    onToggleMute: () => boolean,
  ) {
    this.startBtn.addEventListener('click', () => {
      this.hideTitle();
      onStart();
    });

    this.muteBtn.addEventListener('click', () => {
      const muted = onToggleMute();
      this.setMuteVisual(muted);
    });

    this.helpBtn.addEventListener('click', () => {
      this.toggleControls();
    });
  }

  public hideTitle(): void {
    this.titleOverlay.classList.remove('visible');
    this.hud.classList.remove('hidden');
  }

  public setMuteVisual(muted: boolean): void {
    this.muteIcon.textContent = muted ? '✕' : '♪';
  }

  public toggleControls(): void {
    this.controlsPanel.classList.toggle('collapsed');
  }

  public updateShrines(awakenedCount: number): void {
    this.shrineDots.forEach((dot, idx) => {
      dot.classList.toggle('awakened', idx < awakenedCount);
    });
    this.shrineLabel.textContent = `${awakenedCount} / 4 Shrines`;
  }

  public updateTreasures(placedCount: number, totalCount: number, carriedName: string | null): void {
    this.treasureLabel.textContent = carriedName
      ? `✦ ${placedCount} / ${totalCount} Den · Carrying`
      : `✦ ${placedCount} / ${totalCount} Den`;
  }

  public showZoneBanner(zone: ZoneInfo): void {
    this.zoneName.textContent = zone.name;
    this.zoneSub.textContent = zone.subtitle;
    this.zoneBanner.classList.add('show');
    if (this.zoneTimer !== null) window.clearTimeout(this.zoneTimer);
    this.zoneTimer = window.setTimeout(() => {
      this.zoneBanner.classList.remove('show');
    }, 3600);
  }

  public showToast(message: string, durationMs = 4600): void {
    this.toast.textContent = message;
    this.toast.classList.add('show');
    if (this.toastTimer !== null) window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => {
      this.toast.classList.remove('show');
    }, durationMs);
  }

  public setPrompt(message: string | null): void {
    if (message) {
      this.promptPill.textContent = message;
      this.promptPill.classList.add('show');
    } else {
      this.promptPill.classList.remove('show');
    }
  }
}
