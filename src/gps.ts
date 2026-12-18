import type { GpsPosition, GpsState } from "./types";

/**
 * Geolocation controller.
 *
 * The previous build asked for a single high-accuracy fix and gave up when it
 * timed out. On a phone that is the normal outcome: a GPS fix can take 20-40 s
 * indoors or on a cold start. This controller asks for the accurate fix first
 * and then falls back to a coarse network fix, so "GPS is not working" stops
 * meaning "the first request was slow".
 */
export class GpsController {
  private watchId: number | null = null;
  private listeners = new Set<(s: GpsState) => void>();

  private orientHandler: ((e: DeviceOrientationEvent) => void) | null = null;

  private startCompass(): void {
    if (this.orientHandler || typeof window === "undefined") return;
    const DOE = DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> };
    if (typeof DOE.requestPermission === "function") {
      DOE.requestPermission().catch(() => { /* user denied motion */ });
    }
    this.orientHandler = (e: DeviceOrientationEvent) => {
      // webkitCompassHeading (iOS) is degrees from north; alpha is inverted on some browsers
      const anyE = e as DeviceOrientationEvent & { webkitCompassHeading?: number };
      let heading: number | null = null;
      if (typeof anyE.webkitCompassHeading === "number") {
        heading = anyE.webkitCompassHeading;
      } else if (typeof e.alpha === "number") {
        heading = (360 - e.alpha) % 360;
      }
      if (heading === null || !isFinite(heading)) return;
      const prev = this.state.position;
      if (!prev) return;
      // Only update heading — do not thrash position
      if (prev.heading !== null && Math.abs(prev.heading - heading) < 3) return;
      this.emit({
        position: { ...prev, heading },
        message: this.state.message,
      });
    };
    window.addEventListener("deviceorientation", this.orientHandler, true);
  }

  private stopCompass(): void {
    if (this.orientHandler) {
      window.removeEventListener("deviceorientation", this.orientHandler, true);
      this.orientHandler = null;
    }
  }

  private state: GpsState = { status: "idle", position: null, message: "", method: null };
  private coarseTried = false;

  constructor(onChange?: (s: GpsState) => void) {
    if (onChange) this.listeners.add(onChange);
  }

  subscribe(fn: (s: GpsState) => void): () => void {
    this.listeners.add(fn);
    fn(this.state);
    return () => { this.listeners.delete(fn); };
  }

  getState(): GpsState { return this.state; }

  private emit(patch: Partial<GpsState>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach(l => l(this.state));
  }

  static supported(): boolean {
    return typeof navigator !== "undefined" && "geolocation" in navigator;
  }

  /** Resolve the browser permission state so the UI can explain what to do. */
  static async permission(): Promise<PermissionState | "unknown"> {
    try {
      if (typeof navigator === "undefined" || !("permissions" in navigator)) return "unknown";
      const res = await navigator.permissions.query({ name: "geolocation" as PermissionName });
      return res.state;
    } catch { return "unknown"; }
  }

  async start(): Promise<void> {
    if (!GpsController.supported()) {
      this.emit({ status: "unavailable", message: "This browser does not expose a GPS API." });
      return;
    }
    const perm = await GpsController.permission();
    if (perm === "denied") {
      this.emit({
        status: "denied", method: null,
        message: "Location is blocked for this site. Allow it in your browser's site settings, then press Find my location again."
      });
      return;
    }
    this.stopWatch();
    this.coarseTried = false;
    this.emit({ status: "requesting", message: "Requesting your location…", method: null });
    this.watch();
  }

  private watch(): void {
    this.startCompass();
    this.watchId = navigator.geolocation.watchPosition(
      pos => {
        this.coarseTried = true;
        this.emit({
          status: "active", method: "watch",
          position: (() => {
            const next = this.toPosition(pos);
            const prev = this.state.position;
            if (prev) {
              const dlat = (next.lat - prev.lat) * 111320;
              const dlon = (next.lon - prev.lon) * 111320 * Math.cos(next.lat * Math.PI / 180);
              const dist = Math.hypot(dlat, dlon);
              // Ignore sub-metre jitter that makes the map feel unstable
              if (dist < 1.2 && next.heading === prev.heading) return prev;
            }
            return next;
          })(),
          message: "GPS active · accuracy ±" + Math.round(pos.coords.accuracy ?? 0) + " m"
        });
      },
      err => this.onError(err),
      { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 }
    );
  }

  private toPosition(pos: GeolocationPosition): GpsPosition {
    return {
      lon: pos.coords.longitude,
      lat: pos.coords.latitude,
      accuracy: pos.coords.accuracy ?? 0,
      heading: (typeof pos.coords.heading === "number" && isFinite(pos.coords.heading) && (pos.coords.speed ?? 0) > 0.5)
        ? pos.coords.heading
        : (this.state.position?.heading ?? (typeof pos.coords.heading === "number" ? pos.coords.heading : null)),
      speed: typeof pos.coords.speed === "number" ? pos.coords.speed : null,
      at: Date.now()
    };
  }

  private onError(err: GeolocationPositionError) {
    if (err.code === 1) {
      this.stopWatch();
      this.emit({
        status: "denied", method: null,
        message: "Location permission was denied. Turn it back on for this site in your browser settings, then press Find my location again."
      });
      return;
    }
    if (err.code === 3 && !this.coarseTried) {
      // The accurate fix timed out: ask for the cheap network fix instead of
      // leaving the user with a dead button.
      this.stopWatch();
      this.coarseTried = true;
      this.emit({ status: "requesting", method: "coarse", message: "Still getting a fix… trying network location…" });
      navigator.geolocation.getCurrentPosition(
        pos => {
          this.emit({
            status: "active", method: "coarse", position: this.toPosition(pos),
            message: "Using network location · accuracy ±" + Math.round(pos.coords.accuracy ?? 0) + " m"
          });
          // Keep tracking, but at network accuracy so the marker keeps moving.
          this.watchLoose();
        },
        e2 => this.onError(e2),
        { enableHighAccuracy: false, maximumAge: 60000, timeout: 15000 }
      );
      return;
    }
    if (err.code === 3) {
      this.emit({
        status: "timeout", method: null,
        message: "No GPS fix in time. Move somewhere with a clearer view of the sky, or pick your start point on the map."
      });
      return;
    }
    this.emit({
      status: "error", method: null,
      message: "Could not read your position (" + (err.message || "error " + err.code) + ")."
    });
  }

  private watchLoose(): void {
    this.startCompass();
    this.watchId = navigator.geolocation.watchPosition(
      pos => this.emit({
        status: "active", method: "coarse", position: this.toPosition(pos),
        message: "Using network location · accuracy ±" + Math.round(pos.coords.accuracy ?? 0) + " m"
      }),
      () => { /* keep the last known fix */ },
      { enableHighAccuracy: false, maximumAge: 10000, timeout: 60000 }
    );
  }

  stopWatch() {
    this.stopCompass();
    if (this.watchId !== null) {
      navigator.geolocation.clearWatch(this.watchId);
      this.watchId = null;
    }
  }

  stop() {
    this.stopWatch();
    this.emit({ status: "idle", position: null, method: null, message: "GPS stopped" });
  }

  /** Manual start point, used when the browser cannot give a fix. */
  setManual(lon: number, lat: number, label = "Start point picked on the map") {
    this.emit({
      status: "active", method: "manual", message: label,
      position: { lon, lat, accuracy: 0, heading: null, speed: null, at: Date.now() }
    });
  }
}
