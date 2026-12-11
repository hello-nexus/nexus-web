import { Color } from 'three';
import type { ArcSceneId } from '../sceneIds';
import type { WindowScene } from '../windowScene';
import lakePierUrl from '../assets/lake-pier.jpg';
import goldenBayUrl from '../assets/golden-bay.jpg';
import { createDuskSea } from './duskSea';
import { createPanoramaScene, directionAt } from './panorama';

// Lake Pier by Alexander Scholten and Golden Bay by Greg Zaal, both CC0 from Poly Haven (polyhaven.com).
export function createArcScene(id: ArcSceneId): WindowScene {
  switch (id) {
    case 'lakePier':
      return createPanoramaScene({
        url: lakePierUrl,
        yawDeg: 35,
        light: {
          sunDir: directionAt(3, 11),
          sunColor: new Color(0.62, 0.56, 0.48),
          skyColor: new Color(0.40, 0.48, 0.60),
          bounceColor: new Color(0.26, 0.28, 0.30),
        },
      });
    case 'duskSea':
      return createDuskSea();
    case 'goldenBay':
    default:
      return createPanoramaScene({
        url: goldenBayUrl,
        yawDeg: 118,
        light: {
          sunDir: directionAt(0, 6),
          sunColor: new Color(0.55, 0.36, 0.18),
          skyColor: new Color(0.10, 0.20, 0.42),
          bounceColor: new Color(0.42, 0.28, 0.14),
        },
      });
  }
}
