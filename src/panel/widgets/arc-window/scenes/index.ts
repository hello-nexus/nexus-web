import type { ArcSceneId } from '../sceneIds';
import type { WindowScene } from '../windowScene';
import { createDuskSea } from './duskSea';
import { createRoomScene } from './room';

export function createArcScene(id: ArcSceneId): WindowScene {
  switch (id) {
    case 'duskSea':
      return createDuskSea();
    case 'room':
    default:
      return createRoomScene();
  }
}
