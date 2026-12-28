import { CITY_DIR } from '../config/cityWorld'
/** The map of New Delhi: a picture in the style of OpenStreetMap (scripts/delhi/build-map.mjs), 24 km square and centred on the airport. (c) OpenStreetMap contributors, ODbL. */
export const DELHI_MAP_SIZE = 24000

export const delhiMapUrl = (): string => `${import.meta.env.BASE_URL}${CITY_DIR}/map.webp`
