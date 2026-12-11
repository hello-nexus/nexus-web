export const ARC_SCENE_IDS = ['lakePier', 'goldenBay', 'duskSea'] as const;
export type ArcSceneId = (typeof ARC_SCENE_IDS)[number];
export const DEFAULT_ARC_SCENE: ArcSceneId = 'goldenBay';
