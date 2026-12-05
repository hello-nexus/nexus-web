// Set only by the widget render page: the capture its host calls belong to, so the service can
// keep a render from reaching devices and attribute the widget's errors to it.

let captureId: string | null = null;

export function setRenderCapture(id: string | null): void {
  captureId = id;
}

export function getRenderCapture(): string | null {
  return captureId;
}

let contractDropped = 0;

/** Counts contract findings this page withheld before they reached the service, so the capture can say how many it never saw. */
export function noteContractDropped(count = 1): void {
  if (count > 0) contractDropped += count;
}

export function getContractDropped(): number {
  return contractDropped;
}
