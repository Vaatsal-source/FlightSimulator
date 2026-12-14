import { IS_MAIN_WORLD } from '../../config/worldId'

/** The showcase scenes of the main menu, in the order they play. */
export const MENU_SCENES = [
  { id: 'carrier', title: 'Carrier recovery', caption: 'A fighter trapping a wire on the flight deck' },
  { id: 'landing', title: 'Heavy landing', caption: 'A Boeing 747 landing at Cape Haven International', real: true },
  { id: 'seaplane', title: 'Seaplane departure', caption: 'Taking off from Southbay Seaport', real: true },
  { id: 'airdrop', title: 'Supply drop', caption: 'A heavy transport dropping parachute crates' },
  { id: 'dogfight', title: 'Dogfight', caption: 'Two fighters in a turning fight' },
  { id: 'cruise', title: 'Airliner cruise', caption: 'An airliner above the cloud' },
] as const

export type MenuSceneId = (typeof MENU_SCENES)[number]['id']

type SceneInfo = { id: MenuSceneId; title: string; caption: string; real?: boolean }

/** The scenes this page can show: the two that stand in the real world (Cape Haven, Southbay Seaport) need the main world. */
export const menuScenes = (): readonly SceneInfo[] => (IS_MAIN_WORLD ? MENU_SCENES : MENU_SCENES.filter((m) => !('real' in m)))

/** Seconds each scene plays before the next one (a scene's action loops with this period). */
export const SCENE_SECONDS = 20
