import { WORLD_ID } from '../config/worldId'
import { ArenaProps, BattleSky } from './arena/ArenaProps'
import { MaritimeTraffic } from './traffic/MaritimeTraffic'
import { QUALITY_PROFILES } from '../config/quality'
import { useGameStore } from '../state/gameStore'
import { useMultiplayerStore } from '../state/multiplayerStore'
import { RemoteAircraft } from './remote/RemoteAircraft'
import { useState } from 'react'
import { Flyby } from './remote/Flyby'
import { RaceCourseView } from './race/RaceCourse'
import { AircraftModel } from './aircraft/AircraftModel'
import { Airports } from './airport/Airports'
import { AirportProps } from './airport/AirportProps'
import { Windsocks } from './airport/Windsocks'
import { Carrier } from './airport/Carrier'
import { Escorts } from './airport/Escorts'
import { AirportBuses } from './airport/AirportBuses'
import { AirportModels } from './airport/AirportModels'
import { AirportWalls } from './airport/AirportWalls'
import { Seaports } from './airport/Seaports'
import { EdgeBackdrop } from './environment/EdgeBackdrop'
import { CARRIER_SHIPS } from '../config/carrier'
import { CrashEffects } from './effects/CrashEffects'
import { CombatEffects } from './effects/CombatEffects'
import { Balloons } from './effects/Balloons'
import { DominationSites } from './effects/DominationSites'
import { SearchTargets } from './effects/SearchTargets'
import { SonicEffects } from './effects/SonicEffects'
import { WaterSpray } from './effects/WaterSpray'
import { WaterWash } from './effects/WaterWash'
import { StrikeRangeView } from './effects/StrikeRangeView'
import { DropView } from './effects/DropView'
import { EscortAircraft } from './effects/EscortAircraft'
import { Storm } from './effects/Storm'
import { SpeedStreaks } from './effects/SpeedStreaks'
import { GroundTraffic } from './traffic/GroundTraffic'
import { JetBridge } from './airport/JetBridge'
import { GateVehicles } from './airport/GateVehicles'
import { EngineHeat } from './effects/EngineHeat'
import { DelhiBuildings } from './delhi/DelhiBuildings'
import { BarcelonaTerminals } from './barcelona/BarcelonaTerminals'
import { DelhiAirport } from './delhi/DelhiAirport'
import { DelhiBuses } from './delhi/DelhiBuses'
import { TaxiRoute } from './airport/TaxiRoute'
import { CameraRig } from './camera/CameraRig'
import { CockpitModel } from './cockpit/CockpitModel'
import { AirContext } from './environment/airContext'
import { CloudLayers } from './environment/CloudLayers'
import { Clouds } from './environment/Clouds'
import { environmentFor } from './environment/constants'
import { Lighting } from './environment/Lighting'
import { Sky } from './environment/Sky'
import { Water } from './environment/Water'
import { Rings } from './rings/Rings'
import { Scenery } from './scenery/Scenery'
import { TerrainSystem } from './terrain/TerrainSystem'
import { TrafficFleet } from './traffic/TrafficFleet'
import type { FlightWorldProps } from './types'
import { IS_BARCELONA, IS_CITY_WORLD } from '../config/cityWorld'

/**
 * The whole 3D scene: sky, lighting, streamed terrain and trees, water,
 * airport, clouds, rings, aircraft and camera. Rendering only: it consumes
 * the physics state.
 *
 * The content is keyed on the quality level, so a quality change unmounts the
 * old subtree (each part disposes its GPU resources in an effect cleanup) and
 * builds a fresh one.
 */
export function FlightWorld(props: FlightWorldProps) {
  return (
    <AirContext.Provider value={props.air}>
      <WorldContent key={props.quality} {...props} />
    </AirContext.Provider>
  )
}

function WorldContent({
  renderState,
  terrain,
  quality,
  cameraMode,
  rings,
  mouseSensitivity,
  timeOfDay,
  weather,
}: FlightWorldProps) {
  const profile = QUALITY_PROFILES[quality]
  const shadows = useGameStore((s) => s.settings.shadows)
  const [flyby] = useState(() => new Flyby())
  const env = environmentFor(timeOfDay, weather)
  // Multiplayer only: the roster is empty in single player, so nothing extra mounts.
  const hasOtherPilots = useMultiplayerStore((s) => s.roster.length > 1)
  // A dogfight is a military affair: no airliners in the sky (and none at the gates, see AirportProps).
  const inDogfight = useMultiplayerStore((s) => s.mode === 'dogfight' && s.status !== 'idle')
  return (
    <>
      <fog attach="fog" args={[WORLD_ID === 'battlefield' ? '#8a6650' : env.fogColor, profile.fogFar * env.fogScale * 0.25, profile.fogFar * env.fogScale]} />

      {/* The camera rig runs first so everything that follows the camera sees its final pose. */}
      <CameraRig flyby={flyby} renderState={renderState} terrain={terrain} mode={cameraMode} mouseSensitivity={mouseSensitivity} />
      {WORLD_ID === 'battlefield' ? <BattleSky fogFar={profile.fogFar * env.fogScale} /> : <Sky timeOfDay={timeOfDay} weather={weather} detail={profile.terrainDetail} />}
      {WORLD_ID !== 'battlefield' && <EdgeBackdrop timeOfDay={timeOfDay} weather={weather} />}
      {/* No shadow-casting sun means no shadow pass and no per-pixel shadow lookups, whatever the meshes ask for. */}
      <Lighting renderState={renderState} profile={shadows ? profile : { ...profile, shadows: false }} timeOfDay={timeOfDay} weather={weather} />

      <TerrainSystem terrain={terrain} profile={profile} weather={weather} timeOfDay={timeOfDay} />
      <Scenery terrain={terrain} />
      <Water profile={profile} timeOfDay={timeOfDay} weather={weather} />
      <Airports shadows={profile.shadows} />
      <AirportWalls shadows={profile.shadows} />
      <AirportBuses />
      <AirportProps />
      <AirportModels />
      <Seaports />
      <Windsocks />
      {CARRIER_SHIPS.map((c) => (
        <Carrier key={c.id} ship={c} drawDistance={profile.fogFar * 1.05 + 900} />
      ))}
      {CARRIER_SHIPS.map((c) => (
        <Escorts key={`escorts-${c.id}`} ship={c} drawDistance={profile.fogFar * 1.05 + 900} />
      ))}
      <GroundTraffic />
      <MaritimeTraffic />
      <TaxiRoute />
      {!IS_BARCELONA && <JetBridge />}
      <GateVehicles renderState={renderState} />
      <EngineHeat renderState={renderState} />
      {IS_BARCELONA && <BarcelonaTerminals />}
      {IS_CITY_WORLD && <DelhiBuildings />}
      {IS_CITY_WORLD && <DelhiAirport />}
      {IS_CITY_WORLD && <DelhiBuses />}
      <ArenaProps terrain={terrain} />
      {/* The battlefield's sky has its own smoke and cloud. */}
      {WORLD_ID !== 'battlefield' && <CloudLayers profile={profile} timeOfDay={timeOfDay} weather={weather} />}
      {WORLD_ID !== 'battlefield' && <Clouds profile={profile} timeOfDay={timeOfDay} weather={weather} />}
      {!inDogfight && <TrafficFleet terrain={terrain} profile={profile} />}
      {rings && <Rings course={rings} />}
      <AircraftModel renderState={renderState} cameraMode={cameraMode} shadows={profile.shadows} />
      <CrashEffects renderState={renderState} terrain={terrain} />
      <CombatEffects renderState={renderState} />
      <SpeedStreaks flyby={flyby} renderState={renderState} quality={quality} />
      <SonicEffects renderState={renderState} />
      <WaterSpray renderState={renderState} />
      <WaterWash renderState={renderState} terrain={terrain} />
      <StrikeRangeView terrain={terrain} />
      <DropView terrain={terrain} />
      <EscortAircraft shadows={profile.shadows} />
      <Balloons />
      <DominationSites />
      <SearchTargets />
      {(weather === 'thunderstorm' || weather === 'rain') && <Storm renderState={renderState} quality={quality} terrain={terrain} lightning={weather === 'thunderstorm'} />}
      {cameraMode === 'cockpit' && <CockpitModel renderState={renderState} />}
      {hasOtherPilots && <RemoteAircraft flyby={flyby} player={renderState} terrain={terrain} shadows={profile.shadows} />}
      <RaceCourseView terrain={terrain} shadows={profile.shadows} />
    </>
  )
}
