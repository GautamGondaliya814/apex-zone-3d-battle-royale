import { KeyBindings } from './types';

const CANONICAL_CODES: Record<keyof KeyBindings, string> = {
  forward: 'KeyW',
  backward: 'KeyS',
  left: 'KeyA',
  right: 'KeyD',
  sprint: 'ShiftLeft',
  jump: 'Space',
  crouch: 'KeyC',
  prone: 'KeyZ',
  reload: 'KeyR',
  interact: 'KeyE',
  map: 'KeyM',
  inventory: 'Tab',
  shoulder: 'KeyX',
  fireMode: 'KeyB',
  cameraToggle: 'KeyV',
};

export class InputManager {
  public keys = new Set<string>();
  private justPressed = new Set<string>();
  public mouseDeltaX = 0;
  public mouseDeltaY = 0;
  public mouseDownLeft = false;
  public mouseDownRight = false;
  private leftJustPressed = false;
  public wheelDelta = 0;
  public pointerLocked = false;
  private sensitivity = 1.0;
  private adsSensitivity = 0.78;
  private scopeSensitivity = 0.55;
  private sensMode: 'hip' | 'ads' | 'scope' = 'hip';
  private invertY = false;
  private gameplayActive = false;
  private bindMap = new Map<string, string>(); // userKeyCode -> canonicalGameCode

  constructor(private canvas: HTMLCanvasElement) {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('mousemove', this.onMouseMove);
    window.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mouseup', this.onMouseUp);
    window.addEventListener('wheel', this.onWheel, { passive: true });
    window.addEventListener('contextmenu', this.onContextMenu);
    window.addEventListener('blur', this.onWindowBlur);
    document.addEventListener('visibilitychange', this.onWindowBlur);
    document.addEventListener('pointerlockchange', this.onPointerLockChange);
  }

  public setSettings(
    sensitivity: number,
    invertY: boolean,
    adsSensitivity = 0.78,
    scopeSensitivity = 0.55
  ): void {
    this.sensitivity = sensitivity;
    this.invertY = invertY;
    this.adsSensitivity = adsSensitivity;
    this.scopeSensitivity = scopeSensitivity;
  }

  public setSensitivityMode(mode: 'hip' | 'ads' | 'scope'): void {
    this.sensMode = mode;
  }

  public setGameplayActive(active: boolean): void {
    this.gameplayActive = active;
  }

  public setKeybinds(kb?: KeyBindings): void {
    this.bindMap.clear();
    if (!kb) return;
    (Object.keys(CANONICAL_CODES) as (keyof KeyBindings)[]).forEach((action) => {
      const bound = kb[action];
      const canonical = CANONICAL_CODES[action];
      if (bound && canonical && bound !== canonical) {
        this.bindMap.set(bound, canonical);
      }
    });
  }

  private mapCode(code: string): string {
    return this.bindMap.get(code) ?? code;
  }

  public requestLock(): void {
    try {
      if (document.pointerLockElement !== this.canvas && this.canvas.requestPointerLock) {
        const res = this.canvas.requestPointerLock() as unknown as Promise<void> | undefined;
        res?.catch?.(() => {});
      }
    } catch {
      // Ignore pointer lock rejection when not triggered by a user gesture
    }
  }

  public releaseLock(): void {
    if (document.pointerLockElement === this.canvas) {
      document.exitPointerLock?.();
    }
  }

  private onWindowBlur = (): void => {
    this.keys.clear();
    this.justPressed.clear();
    this.mouseDownLeft = false;
    this.mouseDownRight = false;
    this.leftJustPressed = false;
  };

  private onPointerLockChange = (): void => {
    this.pointerLocked = document.pointerLockElement === this.canvas;
    if (!this.pointerLocked) {
      this.mouseDownLeft = false;
      this.mouseDownRight = false;
    }
  };

  private onKeyDown = (e: KeyboardEvent): void => {
    // Do not intercept keystrokes while typing in inputs/selects
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

    if (
      (this.pointerLocked || this.gameplayActive) &&
      ['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code)
    ) {
      e.preventDefault();
    }
    const mapped = this.mapCode(e.code);
    if (!this.keys.has(mapped)) {
      this.justPressed.add(mapped);
    }
    this.keys.add(mapped);
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(this.mapCode(e.code));
  };

  private onMouseMove = (e: MouseEvent): void => {
    if (!this.pointerLocked) return;
    const modeMult =
      this.sensMode === 'scope'
        ? this.scopeSensitivity
        : this.sensMode === 'ads'
        ? this.adsSensitivity
        : 1.0;
    const scale = 0.0022 * this.sensitivity * modeMult;
    this.mouseDeltaX += e.movementX * scale;
    this.mouseDeltaY += e.movementY * scale * (this.invertY ? -1 : 1);
  };

  private onMouseDown = (e: MouseEvent): void => {
    if (!this.pointerLocked) return;
    if (e.button === 0) {
      if (!this.mouseDownLeft) this.leftJustPressed = true;
      this.mouseDownLeft = true;
    } else if (e.button === 2) {
      this.mouseDownRight = true;
    }
  };

  private onMouseUp = (e: MouseEvent): void => {
    if (e.button === 0) this.mouseDownLeft = false;
    if (e.button === 2) this.mouseDownRight = false;
  };

  private onWheel = (e: WheelEvent): void => {
    if (!this.pointerLocked) return;
    this.wheelDelta += Math.sign(e.deltaY);
  };

  private onContextMenu = (e: MouseEvent): void => {
    if (this.pointerLocked || this.gameplayActive) e.preventDefault();
  };

  public isDown(code: string): boolean {
    return this.keys.has(code);
  }

  public consumePress(code: string): boolean {
    if (this.justPressed.has(code)) {
      this.justPressed.delete(code);
      return true;
    }
    return false;
  }

  public consumeLeftClick(): boolean {
    if (this.leftJustPressed) {
      this.leftJustPressed = false;
      return true;
    }
    return false;
  }

  public consumeMouseDelta(): { dx: number; dy: number } {
    const dx = this.mouseDeltaX;
    const dy = this.mouseDeltaY;
    this.mouseDeltaX = 0;
    this.mouseDeltaY = 0;
    return { dx, dy };
  }

  public consumeWheel(): number {
    const w = this.wheelDelta;
    this.wheelDelta = 0;
    return w;
  }

  public endFrame(): void {
    this.justPressed.clear();
    this.leftJustPressed = false;
  }

  public dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('mousemove', this.onMouseMove);
    window.removeEventListener('mousedown', this.onMouseDown);
    window.removeEventListener('mouseup', this.onMouseUp);
    window.removeEventListener('wheel', this.onWheel);
    window.removeEventListener('contextmenu', this.onContextMenu);
    window.removeEventListener('blur', this.onWindowBlur);
    document.removeEventListener('visibilitychange', this.onWindowBlur);
    document.removeEventListener('pointerlockchange', this.onPointerLockChange);
  }
}
