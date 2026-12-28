/** The city maps the data scripts can build (env CITY=delhi|barcelona; default delhi): where the map is centred, the ground height, and where its files go. */
export const CITIES = {
  delhi: { id: 'delhi', origin: { lat: 28.5562, lon: 77.1 }, groundM: 237, dir: 'delhi', code: 'VIDP', prefix: 'delhi' },
  // Barcelona-El Prat (LEBL), the airport's reference point; the ground there is at 4 m above the sea.
  barcelona: { id: 'barcelona', origin: { lat: 41.2974, lon: 2.0833 }, groundM: 4, dir: 'barcelona', code: 'LEBL', prefix: 'barcelona' },
}
export const CITY = CITIES[process.env.CITY ?? 'delhi']
