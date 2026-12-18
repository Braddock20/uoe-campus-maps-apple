/**
 * Device compass.
 *
 * Gives the direction the person is FACING (degrees clockwise from north), independent of
 * how the screen is rotated:
 *  - phone held upright (normal walking pose): direction the back of the phone points;
 *  - phone held flat: direction of the top edge, corrected for landscape/portrait rotation.
 * Android uses the *absolute* orientation event (true compass); iOS uses webkitCompassHeading.
 */
const D2R = Math.PI / 180;

function screenAngle(): number {
  const so = (screen as any).orientation;
  if (so && typeof so.angle === "number") return so.angle;
  const wo = (window as any).orientation;
  return typeof wo === "number" ? (wo + 360) % 360 : 0;
}

/** Direction the back of the device points (W3C reference formula). */
function backFacingHeading(alpha: number, beta: number, gamma: number): number {
  const x = beta * D2R, y = gamma * D2R, z = alpha * D2R;
  const cY = Math.cos(y), cZ = Math.cos(z), sX = Math.sin(x), sY = Math.sin(y), sZ = Math.sin(z);
  const vx = -cZ * sY - sZ * sX * cY;
  const vy = -sZ * sY + cZ * sX * cY;
  let h = Math.atan2(vx, vy) / D2R;
  if (h < 0) h += 360;
  return h;
}

export class Compass {
  private cb: (heading: number) => void;
  private attached = false;
  private sx = 0; private sy = 0; private primed = false;
  private lastEmit = 0; private lastValue = -999;
  private abs = false;

  constructor(cb: (heading: number) => void) { this.cb = cb; }

  /** Must be called from a user gesture on iOS (it shows the motion-permission prompt). */
  request(): Promise<boolean> {
    this.attach(); // listen straight away; on iOS events simply start once permission is granted
    const DOE = (window as any).DeviceOrientationEvent;
    if (DOE && typeof DOE.requestPermission === "function") {
      try {
        return Promise.resolve(DOE.requestPermission()).then((r: string) => r === "granted", () => false);
      } catch { return Promise.resolve(false); }
    }
    return Promise.resolve(true);
  }

  private handler = (e: DeviceOrientationEvent) => {
    const any = e as DeviceOrientationEvent & { webkitCompassHeading?: number; absolute?: boolean };
    const beta = typeof e.beta === "number" ? e.beta : 0;
    const gamma = typeof e.gamma === "number" ? e.gamma : 0;
    // 1 = phone lying flat (screen up/down), 0 = upright
    const flatness = Math.abs(Math.cos(beta * D2R) * Math.cos(gamma * D2R));
    const flat = flatness > 0.78;
    let h: number | null = null;

    if (typeof any.webkitCompassHeading === "number" && isFinite(any.webkitCompassHeading)) {
      h = any.webkitCompassHeading;                       // iOS: already tilt-compensated
      if (flat) h = (h + screenAngle()) % 360;            // flat: follow how the screen is turned
    } else if (typeof e.alpha === "number" && (any.absolute || this.abs)) {
      h = flat
        ? ((360 - e.alpha) + screenAngle() + 360) % 360   // flat: top edge heading
        : backFacingHeading(e.alpha, beta, gamma);        // upright: where the back camera points
    }
    if (h === null || !isFinite(h)) return;

    // circular low-pass filter so the arrow does not jitter
    const a = this.primed ? 0.22 : 1;
    this.sx = a * Math.cos(h * D2R) + (1 - a) * this.sx;
    this.sy = a * Math.sin(h * D2R) + (1 - a) * this.sy;
    this.primed = true;
    let out = Math.atan2(this.sy, this.sx) / D2R; if (out < 0) out += 360;
    const now = Date.now();
    const diff = Math.abs(((out - this.lastValue + 540) % 360) - 180);
    if (diff < 2 || now - this.lastEmit < 70) return;
    this.lastEmit = now; this.lastValue = out;
    this.cb(Math.round(out));
  };

  attach(): void {
    if (this.attached || typeof window === "undefined") return;
    this.attached = true;
    const w = window as any;
    if ("ondeviceorientationabsolute" in w) {
      this.abs = true;
      w.addEventListener("deviceorientationabsolute", this.handler as EventListener, true);
    } else {
      w.addEventListener("deviceorientation", this.handler as EventListener, true);
    }
  }

  detach(): void {
    if (!this.attached) return;
    this.attached = false;
    window.removeEventListener("deviceorientationabsolute", this.handler as EventListener, true);
    window.removeEventListener("deviceorientation", this.handler as EventListener, true);
    this.primed = false;
  }
}
