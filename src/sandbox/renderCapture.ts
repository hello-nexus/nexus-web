// Set only by the widget render page: the capture its host calls belong to, so the service can
// keep a render from reaching devices and attribute the widget's errors to it.

let captureId: string | null = null;

export function setRenderCapture(id: string | null): void {
  captureId = id;
}

export function getRenderCapture(): string | null {
  return captureId;
}
