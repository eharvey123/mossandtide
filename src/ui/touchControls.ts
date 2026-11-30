export interface TouchActionHandlers {
  onFirstTouch: () => void;
  onJumpChange: (held: boolean) => void;
  onYip: () => void;
  onScentToggle: (active: boolean) => void;
  onDig: () => void;
  onRest: () => void;
  onSpin: () => void;
  onOrbit: (dx: number, dy: number) => void;
  onPinchZoom: (deltaDist: number) => void;
}

export class TouchControls {
  public isTouchDevice: boolean;
  public analogX = 0;
  public analogZ = 0;
  public sprint = false;
  public scentToggled = false;

  private readonly joystickEl = document.getElementById('touch-joystick')!;
  private readonly knobEl = document.getElementById('joystick-knob')!;
  private readonly btnJump = document.getElementById('btn-jump')!;
  private readonly btnYip = document.getElementById('btn-yip')!;
  private readonly btnScent = document.getElementById('btn-scent')!;
  private readonly btnDig = document.getElementById('btn-dig')!;
  private readonly btnDigLabel = document.getElementById('btn-dig-label')!;
  private readonly btnRest = document.getElementById('btn-rest')!;
  private readonly btnSpin = document.getElementById('btn-spin')!;

  private joystickPointerId: number | null = null;
  private joystickCenterX = 0;
  private joystickCenterY = 0;
  private joystickMaxRadius = 42;

  private readonly activeCanvasTouches = new Map<number, { x: number; y: number }>();
  private lastPinchDist = 0;

  constructor(canvas: HTMLCanvasElement, handlers: TouchActionHandlers) {
    this.isTouchDevice =
      window.matchMedia('(pointer: coarse)').matches ||
      (navigator.maxTouchPoints > 0 && window.innerWidth <= 1024);

    if (this.isTouchDevice) {
      document.body.classList.add('touch-mode');
    }

    // Activate touch UI on hybrid touchscreens if the user taps with a finger
    window.addEventListener(
      'pointerdown',
      (e) => {
        if (e.pointerType === 'touch' && !this.isTouchDevice) {
          this.isTouchDevice = true;
          document.body.classList.add('touch-mode');
        }
      },
      { passive: true },
    );

    this.bindJoystick(handlers);
    this.bindButtons(handlers);
    this.bindCanvasTouchCamera(canvas, handlers);
  }

  private bindJoystick(handlers: TouchActionHandlers): void {
    const updateKnob = (clientX: number, clientY: number) => {
      const dx = clientX - this.joystickCenterX;
      const dy = clientY - this.joystickCenterY;
      const dist = Math.hypot(dx, dy);
      const clamped = Math.min(dist, this.joystickMaxRadius);
      const angle = Math.atan2(dy, dx);
      const kx = Math.cos(angle) * clamped;
      const ky = Math.sin(angle) * clamped;

      this.knobEl.style.transform = `translate3d(${kx.toFixed(1)}px, ${ky.toFixed(1)}px, 0)`;

      const norm = clamped / this.joystickMaxRadius;
      if (norm < 0.12) {
        this.analogX = 0;
        this.analogZ = 0;
        this.sprint = false;
        this.joystickEl.classList.remove('sprinting');
      } else {
        this.analogX = kx / this.joystickMaxRadius;
        this.analogZ = ky / this.joystickMaxRadius;
        this.sprint = norm > 0.84;
        this.joystickEl.classList.toggle('sprinting', this.sprint);
      }
    };

    const resetKnob = () => {
      this.joystickPointerId = null;
      this.analogX = 0;
      this.analogZ = 0;
      this.sprint = false;
      this.knobEl.style.transform = 'translate3d(0, 0, 0)';
      this.joystickEl.classList.remove('sprinting');
    };

    this.joystickEl.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      handlers.onFirstTouch();
      if (this.joystickPointerId !== null) return;
      this.joystickPointerId = e.pointerId;
      this.joystickEl.setPointerCapture(e.pointerId);
      const rect = this.joystickEl.getBoundingClientRect();
      this.joystickCenterX = rect.left + rect.width / 2;
      this.joystickCenterY = rect.top + rect.height / 2;
      this.joystickMaxRadius = rect.width * 0.36;
      updateKnob(e.clientX, e.clientY);
    });

    this.joystickEl.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.joystickPointerId) return;
      e.preventDefault();
      updateKnob(e.clientX, e.clientY);
    });

    this.joystickEl.addEventListener('pointerup', (e) => {
      if (e.pointerId !== this.joystickPointerId) return;
      resetKnob();
    });

    this.joystickEl.addEventListener('pointercancel', (e) => {
      if (e.pointerId !== this.joystickPointerId) return;
      resetKnob();
    });
  }

  private bindButtons(handlers: TouchActionHandlers): void {
    // Jump / Hold briefly to Pounce
    let jumpPointerId: number | null = null;
    this.btnJump.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      handlers.onFirstTouch();
      jumpPointerId = e.pointerId;
      this.btnJump.setPointerCapture(e.pointerId);
      this.btnJump.classList.add('pressed');
      handlers.onJumpChange(true);
    });
    const releaseJump = (e: PointerEvent) => {
      if (e.pointerId !== jumpPointerId) return;
      jumpPointerId = null;
      this.btnJump.classList.remove('pressed');
      handlers.onJumpChange(false);
    };
    this.btnJump.addEventListener('pointerup', releaseJump);
    this.btnJump.addEventListener('pointercancel', releaseJump);

    // Yip / Call Kits
    this.btnYip.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      handlers.onFirstTouch();
      this.btnYip.classList.add('pressed');
      handlers.onYip();
      window.setTimeout(() => this.btnYip.classList.remove('pressed'), 140);
    });

    // Scent Vision (Toggle on touch so player can move & steer freely while following ribbons!)
    this.btnScent.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      handlers.onFirstTouch();
      this.scentToggled = !this.scentToggled;
      this.btnScent.classList.toggle('active', this.scentToggled);
      this.btnScent.setAttribute('aria-pressed', String(this.scentToggled));
      handlers.onScentToggle(this.scentToggled);
    });

    // Dig / Carry / Place Treasure
    this.btnDig.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      handlers.onFirstTouch();
      this.btnDig.classList.add('pressed');
      handlers.onDig();
      window.setTimeout(() => this.btnDig.classList.remove('pressed'), 140);
    });

    // Curl Up & Rest
    this.btnRest.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      handlers.onFirstTouch();
      handlers.onRest();
    });

    // Tail-Chase Spin
    this.btnSpin.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      handlers.onFirstTouch();
      this.btnSpin.classList.add('pressed');
      handlers.onSpin();
      window.setTimeout(() => this.btnSpin.classList.remove('pressed'), 160);
    });
  }

  private bindCanvasTouchCamera(canvas: HTMLCanvasElement, handlers: TouchActionHandlers): void {
    const getPinchDistance = (): number => {
      const pts = Array.from(this.activeCanvasTouches.values());
      if (pts.length < 2) return 0;
      return Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
    };

    canvas.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'touch') return;
      e.preventDefault();
      handlers.onFirstTouch();
      this.activeCanvasTouches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.activeCanvasTouches.size === 2) {
        this.lastPinchDist = getPinchDistance();
      }
    });

    window.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'touch') return;
      const prev = this.activeCanvasTouches.get(e.pointerId);
      if (!prev) return;
      const dx = e.clientX - prev.x;
      const dy = e.clientY - prev.y;
      prev.x = e.clientX;
      prev.y = e.clientY;

      if (this.activeCanvasTouches.size === 1) {
        handlers.onOrbit(dx, dy);
      } else if (this.activeCanvasTouches.size === 2) {
        const dist = getPinchDistance();
        if (this.lastPinchDist > 0) {
          handlers.onPinchZoom(this.lastPinchDist - dist);
        }
        this.lastPinchDist = dist;
      }
    });

    const endTouch = (e: PointerEvent) => {
      if (e.pointerType !== 'touch') return;
      this.activeCanvasTouches.delete(e.pointerId);
      if (this.activeCanvasTouches.size < 2) {
        this.lastPinchDist = 0;
      }
    };

    window.addEventListener('pointerup', endTouch);
    window.addEventListener('pointercancel', endTouch);
  }

  public updateContextualButtons(
    isResting: boolean,
    digContext: 'dig' | 'pickup' | 'place' | 'drop' | 'none',
  ): void {
    this.btnRest.classList.toggle('active', isResting);

    if (digContext === 'dig') {
      this.btnDigLabel.textContent = 'Dig';
      this.btnDig.classList.add('highlight');
    } else if (digContext === 'pickup') {
      this.btnDigLabel.textContent = 'Take';
      this.btnDig.classList.add('highlight');
    } else if (digContext === 'place') {
      this.btnDigLabel.textContent = 'Place';
      this.btnDig.classList.add('highlight');
    } else if (digContext === 'drop') {
      this.btnDigLabel.textContent = 'Drop';
      this.btnDig.classList.remove('highlight');
    } else {
      this.btnDigLabel.textContent = 'Dig';
      this.btnDig.classList.remove('highlight');
    }
  }
}
