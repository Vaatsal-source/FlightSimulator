/**
 * One flight: physics + keyboard + challenge + render/telemetry publishing.
 * Owns the fixed-timestep loop; the R3F driver calls frame() once per frame.
 * Owned by the orchestrator.
 */

import { glocRule } from '../state/glocRule'
import { controlAuthority, gEffects, newGState, stepG } from '../game/gloc'
import { AutopilotController } from '../autopilot/Autopilot'
import { AutoTakeoff } from '../autopilot/autoTakeoff'
import { useCareerStore } from '../career/careerStore'
import { BalloonField } from '../game/balloons'
import { currentDominationMap, ZONE_WARNING_S } from '../game/domination'
import { useBalloonStore } from '../state/balloonStore'
import { FlightRecorder } from '../career/recorder'
import { useGameStore } from '../state/gameStore'
import { LandingAssist } from '../autopilot/landingAssist'
import { Navigator } from '../autopilot/navigator'
import { getAircraft, isFighter } from '../config/aircraftCatalog'
import { AP_MIN_HEIGHT } from '../autopilot/tuning'
import type { AutopilotTargets, TargetField } from '../autopilot/types'
import { getAircraftConfig } from '../config/aircraft'
import type { AircraftId } from '../config/aircraftCatalog'
import { GRAVITY } from '../simulation/atmosphere'
import { approachGuidance, getRunwayEnd, headingVector, nearestAirport, runwayEnds, type RunwayEnd } from '../game/airportGeometry'
import { createChallenge, type Challenge } from '../game/challenges'
import type { Job } from '../game/jobs'
import { leagueScore } from '../game/races'
import { AirMass } from '../simulation/airMass'
import { newTurnaround, type GateServices } from '../game/gateServices'
import { ArrivalOps, planArrivalRoute } from '../game/arrivalOps'
import { AIRPORTS, getAirport } from '../config/airports'
import { announceCarrier, useCarrierStore } from '../state/carrierStore'
import type { CarrierShip } from '../config/carrier'
import { ARRESTING_GEAR, CARRIER_DECK, CATAPULT, CATAPULT_LANES, carrierAt, isCarrierId, onCarrierDeck } from '../config/carrier'
import { fxBus } from '../state/fxBus'
import { Wreck, classifyCrash } from '../simulation/wreck'
import { GroundTraffic, type TrafficPose } from '../game/groundTraffic'
import { PUSH_DISTANCE, Pushback, pushbackTarget } from '../game/pushback'

/** Seconds for the tug to drive up and connect, and to disconnect and leave. */
const TUG_CONNECT_S = 6
const TUG_LEAVE_S = 6
import { windFor, type WindSetting, type WindState } from '../game/wind'
import { GateServices as ServicesClass } from '../game/gateServices'
import { gateStandSpawn, GroundOps, planTaxiRoute, type GroundInputs, type GroundView } from '../game/groundOps'
import { runwayLandedOn } from '../game/runwayLanding'
import { computeLoadSheet, defaultLoading, fuelBurnKg, type Loading } from '../game/loading'
import { atMultiplayerStart, HOME_PLACE, spawnFor, type FlightPlace } from '../game/spawns'
import { safePitchAtHeight, techniqueFor, type Technique } from '../game/technique'
import { RING_COURSE } from '../game/courses'
import { LESSON_MODES, type FlightResult, type GameMode, type RingCourseView } from '../game/types'
import { KeyboardControls } from '../input/keyboard'
import { AircraftPhysics } from '../simulation/AircraftPhysics'
import { FixedTimestep } from '../simulation/FixedTimestep'
import { interpolatePose } from '../simulation/interpolate'
import type { AircraftRenderState, AircraftState, ControlInputs, FlightModel, SpawnState, TerrainSampler } from '../simulation/types'
import { clearDialed, resetAutopilot, useAutopilotStore } from '../state/autopilotStore'
import { inMultiplayer, useMultiplayerStore } from '../state/multiplayerStore'
import { jobHasPerks, withAirlineTime } from '../career/airlines'
import { useGroundStore } from '../state/groundStore'
import { publishTelemetry, resetTelemetry, type NavInfo } from '../state/telemetry'
import { getTerrainSampler } from '../world/terrain/terrainSampler'
import { StrikeRange } from '../game/strike'
import { setStrikeShots, useStrikeStore } from '../state/strikeStore'
import { pushDroppedLoad, useDropStore } from '../state/dropStore'
import { emitCombat } from '../state/combatFx'
import { useLoading } from '../state/loadTracker'
import { useLongHaul, saveArrival } from '../state/longHaulStore'
import { useClock, currentTimeOfDay } from '../state/clockStore'
import { CRUISE_MS, UTC_OFFSET } from '../game/dayClock'
import { HANDOVER_AT_M, DESCENT_AT_M, CRUISE_AGL_M, alongCourse, routeNow, skipBurnKg, reserveKg } from '../game/longHaul'
import { switchWorld } from '../state/worldSwitch'

const TELEMETRY_INTERVAL = 1 / 30
/** Real seconds between the flight being decided and the results screen (a crash is left time to play out first). */
/** At the end of the catapult shot the stick is held this far back (0..1) for this long (s), so the aircraft rotates and flies off the bow by itself. */
const LAUNCH_PITCH = 0.35
const LAUNCH_ASSIST_SECONDS = 3
/** The nose comes up this many metres before the bow edge of the deck (m). */
const LAUNCH_EDGE_LEAD = 28

const RESULT_DELAY = { success: 1.2, failure: 7 } as const
/** Online a crash only raises the respawn panel, so it does not wait for the whole wreck to play out. */
const ONLINE_FAILURE_DELAY = 2.5
const RAD2DEG = 180 / Math.PI
/** Stick input (from the keys) that takes over from the autopilot. */
const PILOT_OVERRIDE = 0.15
/** Throttle lever movement away from the autothrust's setting that disconnects it. */
const THROTTLE_OVERRIDE = 0.015
/** Change in the aircraft's state worth re-publishing to a disengaged target (SI). */
const TARGET_SYNC_EPS: Record<TargetField, number> = { speed: 0.25, headingDeg: 0.5, altitude: 1, verticalSpeed: 0.1 }

export interface FlightSessionOptions {
  mode: GameMode
  /** Ground the physics collides with; defaults to the mesh at default quality. */
  terrain?: TerrainSampler
  /** Airport and runway end for the start (and the landing target). Defaults to the home field. */
  place?: FlightPlace
  /** Aircraft type for this session (fixed for its lifetime). Default 'trainer'. */
  aircraft?: AircraftId
  /** The commercial job to fly (mode 'job'). */
  job?: Job | null
  /** Multiplayer: start mid-runway (further back for aircraft that need it) instead of at its end. */
  multiplayerStart?: boolean
  onFinish(result: FlightResult): void
}

export class FlightSession {
  private g = newGState()
  private gStick = { pitch: 0, roll: 0, yaw: 0 }
  private gThrottle = 0
  /**
   * Stable sampler handed to the physics. It forwards to the sampler of the
   * currently drawn mesh, which setTerrain() swaps when the quality changes.
   */
  readonly terrain: TerrainSampler = {
    heightAt: (x, z) => this.terrainTarget.heightAt(x, z),
    surfaceAt: (x, z) => this.terrainTarget.surfaceAt(x, z),
  }
  private terrainTarget: TerrainSampler
  readonly physics: FlightModel
  readonly keyboard = new KeyboardControls()
  /** Stable object handed to the ring renderer; the ring challenge mutates nextIndex. */
  readonly ringView: RingCourseView = { rings: RING_COURSE, nextIndex: 0 }
  readonly renderState: AircraftRenderState

  private readonly timestep: FixedTimestep
  private readonly onFinish: (result: FlightResult) => void
  readonly aircraftId: AircraftId
  private multiplayerStart: boolean
  /**
   * The F-22 manoeuvres routinely past the angle where its stall flags trip,
   * so it gets no stall warning or horn (its flight controls protect it).
   */
  readonly stallAlerts: boolean
  private readonly technique: Technique
  /** Flare assist stick per m/s of sink beyond the allowance. */
  private readonly flareAssistGain: number
  private assistsSetting = true
  private landed = false
  private flared = false
  private lastTouchdown: { sink: number; simTime: number } | null = null
  /** A lesson's approach phase (approach autothrust and flare assist), as of the last step. */
  private approachPhase = false
  private autothrustIntegral = 0
  private autothrustBase = 0.4
  private readonly autopilot: AutopilotController
  private readonly landingAssist: LandingAssist
  private readonly autoTakeoff: AutoTakeoff
  private readonly navigator: Navigator
  private navRequestsSeen = 0
  private takeoffRequestsSeen = 0
  private recorder!: FlightRecorder
  private takeoffThrottle = 0
  /** Landing-assist key presses already handled, and the throttle the assist last set. */
  private assistRequestsSeen = 0
  private autolandRequestsSeen = 0
  private carrierRequestsSeen = 0
  private assistThrottle = 0
  private apActive = false
  private athrActive = false
  private athrThrottle = 0
  private apDisconnectCount = 0
  /** Gate departure: the ground-operations state machine, null in other modes. */
  private groundOps: { update(i: GroundInputs & { servicesDone?: boolean }): GroundView; readonly view: GroundView } | null = null
  private parkingBrake = false
  /** The guided departure: the pilot has released the parking brake and the tug may push. */
  private pushGo = false
  /** The carrier catapult: held at the start of the track, then firing until the aircraft has its launch speed or runs out of track. */
  private catapult: { phase: 'ready' | 'firing'; startX: number; startZ: number; speed: number; accel: number } | null = null
  private launchSeen = 0
  /** After the shot the stick is held back until this sim time (s), as a real catapult launch is trimmed to rotate; null when not active. */
  private launchAssistUntil: number | null = null
  /** After the shot the aircraft rides the deck level; the nose comes up only as it reaches the bow edge (set at the shot, cleared when the assist starts). */
  private launchArmed = false
  /** Gliders: how much sun there is to make thermals (0 at night .. 1 at noon in clear weather). */
  private liftSun = 1
  /** The rising air under a glider this step (m/s), for the lift indicator. */
  private updraftNow = 0
  private readonly isGlider: boolean
  /** After a crash: the visible aircraft carries on from the impact (tumbles, skids or sinks). */
  private wreck: Wreck | null = null
  private breakup = false
  /** The last live state before each step, so a crash knows what it hit the ground with. */
  private readonly lastLive = { px: 0, py: 0, pz: 0, vx: 0, vy: 0, vz: 0, qx: 0, qy: 0, qz: 0, qw: 1 }
  /** The turnaround at the stand (gate departure), and otherwise the plain load the aircraft flies with. */
  private services: GateServices | null = null
  private loading: Loading | null = null
  /** The tug at work (gate departure), and the route it leaves towards. */
  private pushback: Pushback | null = null
  private gateRoute: import('../game/groundOps').TaxiRoute | null = null
  private pushTogglesSeen = 0
  /** The tug at the nose wheel: coming up to it, pushing, going away; the pushback is finished once it has pushed. */
  private tug: { stage: 'connecting' | 'pushing' | 'disconnecting'; t: number } | null = null
  private pushDone = false
  /** The cockpit switches: kept for the whole flight (take-off and landing do not touch them), changed by the buttons in the cockpit or on the panel. */
  private cabin = { battery: false, beacon: false, seatbelt: false }
  private traffic: GroundTraffic | null = null
  private readonly trafficScratch: TrafficPose = { visible: false, x: 0, z: 0, headingDeg: 0, lift: 0, pitchDeg: 0, speed: 0, model: 0, waiting: false, onRunway: false }
  readonly air = new AirMass()
  private windSetting: WindSetting = 'calm'
  private windNow: WindState = { x: 0, z: 0, speed: 0, fromDeg: 0 }
  private burnAccum = 0
  private outOfFuel = false
  private loadDirty = false
  private engineTogglesSeen = 0
  private parkingTogglesSeen = 0
  private mode: GameMode
  private place: FlightPlace
  private job: Job | null
  private challenge: Challenge
  private telemetryClock = 0
  private resultDelay: number | null = null
  private reported = false

  /** Closing or reloading the tab mid-flight still saves the flight's XP (the career writes to local storage at once). */
  private readonly onPageHide = (): void => this.commitCareer()

  constructor(options: FlightSessionOptions) {
    if (typeof window !== 'undefined') window.addEventListener('pagehide', this.onPageHide)
    this.terrainTarget = options.terrain ?? getTerrainSampler()
    this.mode = options.mode
    this.place = options.place ?? HOME_PLACE
    this.job = options.job ?? null
    this.aircraftId = options.aircraft ?? 'trainer'
    this.isGlider = getAircraft(this.aircraftId).glider === true
    {
      const cfg = getAircraftConfig(this.aircraftId)
      this.keyboard.maxRollRate = cfg.fbw?.maxRollRate ?? null
      this.keyboard.flapsWithGear = cfg.flapsWithGear && cfg.flapDetents.length > 1
      this.keyboard.speedbrakeGraded = cfg.speedbrake?.graded === true
    }
    this.multiplayerStart = options.multiplayerStart ?? false
    this.stallAlerts = this.aircraftId !== 'f22'
    this.technique = techniqueFor(this.aircraftId)
    // A direct-law stick moves the elevator, a fly-by-wire stick asks for load factor (about
    // 1 g extra at full stick with the gear down): enough to arrest the excess sink in ~1.5 s.
    this.flareAssistGain = getAircraftConfig(this.aircraftId).fbw ? 1 / (GRAVITY * 1.5) : 0.6
    this.onFinish = options.onFinish
    this.autopilot = new AutopilotController(this.aircraftId)
    this.landingAssist = new LandingAssist(this.aircraftId)
    this.autoTakeoff = new AutoTakeoff(this.aircraftId)
    this.recorder = this.newRecorder()
    this.navigator = new Navigator(this.aircraftId)
    this.physics = new AircraftPhysics({
      terrain: this.terrain,
      spawn: this.spawnAt(this.mode, this.place),
      aircraft: this.aircraftId,
    })
    this.timestep = new FixedTimestep({ dt: this.physics.fixedDt, maxFrameDt: 1.7, maxSubSteps: Math.ceil(1.7 / this.physics.fixedDt) })
    this.challenge = createChallenge(this.mode, this.ringView, this.place, this.aircraftId, this.jobWithPerks())
    const s = this.physics.state
    this.renderState = {
      position: { ...s.position },
      orientation: { ...s.orientation },
      velocity: { ...s.velocity },
      surfaces: { ...s.surfaces },
      engineRpm: s.engine.rpm,
      aircraftId: this.aircraftId,
      n1: s.engine.n1,
      afterburner: s.engine.afterburner,
      gearPosition: s.gearPosition,
      speedbrakePosition: s.speedbrakePosition,
      thrustVector: s.thrustVector,
      airspeed: s.airspeed,
      onGround: s.onGround,
      crashed: s.crashed,
      frozen: false,
      teleportId: 0,
    }
    this.captureMotion()
    this.syncKeyboard()
  }

  get currentMode(): GameMode {
    return this.mode
  }

  /** The sun for thermals, 0..1. */
  setLiftSun(sun: number): void {
    this.liftSun = sun
  }

  /** The commercial job the next reset() flies (only used in mode 'job'). */
  setJob(job: Job | null): void {
    this.job = job
  }

  /** Multiplayer: whether the next reset() uses the multiplayer start. */
  setMultiplayerStart(on: boolean, slot = 0): void {
    this.multiplayerStart = on
    this.startSlot = slot
  }

  /** Where this pilot lines up on a shared runway (0 = the front). */
  private startSlot = 0

  /** The spawn for `mode` at `place`, moved to the multiplayer start when online. */
  private spawnAt(mode: GameMode, place: FlightPlace): SpawnState {
    // A gate-to-gate mission starts where a gate departure does: cold and dark on the stand.
    if (mode === 'job' && this.job?.mission?.gate) {
      // A gate-to-gate task begun on the ground at the field starts where the aircraft stands, engines running: it taxis to the stand first.
      const here = this.job.mission.fromHere
      if (here) return { position: { x: here.x, y: getAirport(place.airportId).elevation, z: here.z }, headingDeg: here.headingDeg, airspeed: 0, throttle: 0, flaps: 0, onGround: true, engineRunning: true }
      return gateStandSpawn(place, this.aircraftId)
    }
    const spawn = spawnFor(mode, place, this.aircraftId)
    return this.multiplayerStart ? atMultiplayerStart(spawn, place, this.aircraftId, this.startSlot) : spawn
  }

  /** Collide with the mesh that is actually drawn (call when the quality changes). */
  setTerrain(terrain: TerrainSampler): void {
    this.terrainTarget = terrain
  }

  /** The wind strength; takes effect immediately (its direction follows the airport). */
  setWindSetting(setting: WindSetting): void {
    this.windSetting = setting
    this.applyWind(this.physics.state.simTime)
  }

  /** Feed the wind at `timeS` to the physics. */
  private applyWind(timeS: number, dt = 0): void {
    const airport = AIRPORTS.find((a) => a.id === this.place.airportId) ?? AIRPORTS[0]
    this.windNow = windFor(this.windSetting, airport.id, airport.runways[0].headingDeg, timeS)
    if (dt > 0) {
      const air = this.air
      air.update(this.physics.state, this.windNow, this.terrain, this.liftSun, this.isGlider, dt)
      this.updraftNow = air.vertical
      this.physics.setUpdraft(air.vertical)
      const speed = Math.hypot(air.windX, air.windZ)
      if (speed > 0) {
        const fromDeg = (Math.atan2(-air.windX, air.windZ) * 180 / Math.PI + 360) % 360
        this.windNow = { x: air.windX, z: air.windZ, speed, fromDeg }
      }
    }
    this.physics.setWind(this.windNow.x, this.windNow.z)
  }

  /** Back to the spawn of `mode` at `place` with no leftover state. */
  reset(mode: GameMode = this.mode, place: FlightPlace = this.place): void {
    // A ship has no gates or taxiways: a gate start becomes a take-off from the deck, an arrival a landing on it.
    if (isCarrierId(place.airportId)) {
      if (mode === 'gate') mode = 'takeoff'
      else if (mode === 'arrival') mode = 'landing'
    }
    this.mode = mode
    this.arrested = false
    this.carrierApproach = false
    this.bolterSaid = false
    this.balloons = null
    this.balloonsShown = -1
    this.zoneOutFor = 0
    useBalloonStore.setState({ list: [] })
    this.airborneFor = 0
    this.clearGLoad()
    this.deckFlying = false
    this.deckLanded = false
    this.deckStopFor = null
    this.spotShip = null
    useCarrierStore.setState({ askSpot: false, spotPick: null })
    this.place = place
    // Wind first, so an airborne spawn keeps its airspeed.
    this.air.reset()
    this.physics.setUpdraft(0)
    this.updraftNow = 0
    this.applyWind(0)
    this.physics.reset(this.spawnAt(mode, place))
    this.timestep.reset()
    this.challenge = createChallenge(mode, this.ringView, place, this.aircraftId, this.jobWithPerks())
    this.startStrikeRange(mode)
    this.resultPaid = false
    this.syncKeyboard()
    this.telemetryClock = 0
    this.resultDelay = null
    this.reported = false
    this.landed = false
    this.flared = false
    this.lastTouchdown = null
    this.approachPhase = false
    this.autothrustIntegral = 0
    this.autothrustBase = this.physics.state.controls.throttle
    this.autopilot.reset()
    this.apActive = false
    this.athrActive = false
    this.landingAssist.cancel()
    resetAutopilot()
    this.assistRequestsSeen = useAutopilotStore.getState().assistRequests
    this.autolandRequestsSeen = useAutopilotStore.getState().autolandRequests
    this.carrierRequestsSeen = useAutopilotStore.getState().carrierRequests
    this.commitCareer()
    this.takeoffRequestsSeen = useAutopilotStore.getState().takeoffRequests
    this.autoTakeoff.cancel()
    this.navigator.cancel()
    this.navRequestsSeen = useAutopilotStore.getState().navRequests
    this.engineTogglesSeen = this.keyboard.engineToggles
    this.parkingTogglesSeen = this.keyboard.parkingBrakeToggles
    this.pushTogglesSeen = this.keyboard.pushbackToggles
    this.pushback = null
    this.tug = null
    this.pushDone = false
    this.gateRoute = null
    this.traffic = null
    this.gateArrival = false
    this.gateAirborne = false
    this.gatePositioning = false
    if (mode === 'job' && this.job?.mission?.gate && this.job.mission.fromHere) {
      // The aircraft is on the ground at the field: first taxi in to the jet bridge (the arrival procedure), then the usual departure from the stand.
      const arrive = planArrivalRoute(place, this.aircraftId)
      this.gatePositioning = true
      this.gateRoute = null
      this.traffic = null
      this.services = null
      this.groundOps = new ArrivalOps(arrive, false)
      this.cabin = { battery: true, beacon: true, seatbelt: true }
      this.parkingBrake = false
      useGroundStore.getState().setRoute(arrive)
    } else if (mode === 'gate' || (mode === 'job' && this.job?.mission?.gate)) {
      const route = planTaxiRoute(place, this.aircraftId)
      this.gateRoute = route
      this.traffic = new GroundTraffic(route)
      // The gate departure starts with the ground crew at work: the jet bridge is at the door and the doors are open.
      this.services = newTurnaround(this.aircraftId, 'docked')
      this.groundOps = new GroundOps(route, getAircraft(this.aircraftId).takeoffFlaps, this.services !== null)
      this.cabin = { battery: false, beacon: false, seatbelt: false }
      this.parkingBrake = true
      useGroundStore.getState().setRoute(route)
    } else if (mode === 'arrival') {
      const route = planArrivalRoute(place, this.aircraftId)
      const base = defaultLoading(this.aircraftId)
      const inc = useLongHaul.getState().arrival
      // A long-haul arrival comes with the fuel that was left and the passengers it carried.
      const full = base && inc ? { ...base, fuelKg: Math.max(inc.fuelKg, reserveKg(this.aircraftId)), pax: inc.pax } : base
      // Arrives loaded; the passengers come off at the gate.
      this.services = full ? new ServicesClass(this.aircraftId, full, 'retracted', { target: { pax: 0 }, switchesOn: true }) : null
      this.groundOps = new ArrivalOps(route, this.services !== null)
      this.cabin = { battery: true, beacon: true, seatbelt: true }
      this.parkingBrake = false
      useGroundStore.getState().setRoute(route)
    } else {
      this.services = null
      this.groundOps = null
      this.parkingBrake = false
      // Any other start: the switches are on if the engines already run (a take-off from the runway, a start in the air), else off.
      const running = this.physics.state.engine.running
      this.cabin = { battery: true, beacon: running, seatbelt: running }
      useGroundStore.getState().setRoute(null)
    }
    this.catapult = null
    this.launchAssistUntil = null
    this.launchArmed = false
    this.wreck = null
    this.breakup = false
    this.captureMotion()
    this.launchSeen = this.keyboard.launchPresses
    if (isCarrierId(place.airportId) && (mode === 'takeoff' || mode === 'freeFlight' || mode === 'job') && this.physics.state.onGround) {
      // On the cat: held by the shuttle until the pilot has full power and calls for the shot.
      const s = this.physics.state
      this.catapult = { phase: 'ready', startX: s.position.x, startZ: s.position.z, speed: 0, accel: 0 }
      this.parkingBrake = true
      useAutopilotStore.setState({ message: 'On the catapult: full throttle, then press L to launch' })
    }
    this.loading = this.services ? null : defaultLoading(this.aircraftId)
    this.burnAccum = 0
    this.outOfFuel = false
    this.lhFlown = 0
    this.lhHandedOver = false
    useLongHaul.getState().setFlown(0)
    // A long-haul arrival carries on from the time it left the other map with.
    this.clockH = (mode === 'arrival' ? useLongHaul.getState().arrival?.elapsedH : undefined) ?? 0
    useClock.setState({ elapsedH: this.clockH })
    this.applyLoad()
    this.renderState.teleportId++
    this.syncRenderState(1)
    this.publish()
  }

  applyCrash(reason: string, destroyed: boolean): void {
    if (this.physics.state.crashed) return
    this.breakup = destroyed && !this.physics.state.onGround
    this.physics.forceCrash(reason)
  }

  /** Called once per rendered frame. While frozen (paused, results) nothing advances. */
  frame(frameDt: number, frozen: boolean): void {
    // Nothing flies while the loading screen is up.
    frozen ||= useLoading.getState().loading
    this.renderState.frozen = frozen
    if (frozen) return
    // Long-haul time acceleration: only high up in the cruise, never on the ground or low down.
    const lh = useLongHaul.getState()
    const s0 = this.physics.state
    const rate = lh.plan && (this.mode === 'gate' || this.mode === 'freeFlight') && !lh.arrival && !s0.onGround && s0.heightAboveGround > CRUISE_AGL_M ? lh.rate : 1
    const alpha = this.timestep.advance(Math.min(frameDt, 0.1) * rate, this.stepOnce)
    if (this.physics.state.crashed) {
      this.wreck ??= this.startWreck()
      this.wreck.step(Math.min(frameDt, 0.1))
      fxBus.crash.hits = this.wreck.hits
    }
    this.syncRenderState(alpha)

    this.telemetryClock += frameDt
    if (this.telemetryClock >= TELEMETRY_INTERVAL) {
      this.telemetryClock %= TELEMETRY_INTERVAL
      this.publish()
    }

    const result = this.challenge.result
    if (result && !this.reported) {
      this.resultDelay ??= result.outcome === 'failure' && this.multiplayerStart ? ONLINE_FAILURE_DELAY : RESULT_DELAY[result.outcome]
      this.resultDelay -= frameDt
      if (this.resultDelay <= 0) {
        this.reported = true
        this.publish()
        this.onFinish(result)
      }
    }
  }

  /** The recorder for the career: where it is, whether it is night or poor weather, and what the ground is. */
  private newRecorder(): FlightRecorder {
    return new FlightRecorder(this.aircraftId, {
      airportAt: (x, z) => {
        let best: { id: string; carrier: boolean; d: number } | null = null
        for (const a of AIRPORTS) {
          const d = Math.hypot(a.center.x - x, a.center.z - z)
          if (d < 3500 && (!best || d < best.d)) best = { id: a.id, carrier: a.class === 'carrier', d }
        }
        return best
      },
      night: () => currentTimeOfDay() === 'night',
      badWeather: () => ['overcast', 'rain', 'fog', 'thunderstorm'].includes(useGameStore.getState().settings.weather),
      onWater: (x, z) => this.terrain.surfaceAt(x, z) === 'water',
    })
  }

  /** A gate-to-gate mission: the aircraft has been up (so its next touchdown is the arrival), and the arrival ground operation is running. */
  private gateAirborne = false
  private gateArrival = false
  /** A gate-to-gate task begun on the ground: the aircraft is taxiing in to the stand, where the departure procedure begins. */
  private gatePositioning = false

  /** Parked at the stand with the engines off: the passengers are not to be taken off but put on board, so the departure starts here. */
  private watchGatePositioning(): void {
    if (!this.gatePositioning || !(this.groundOps instanceof ArrivalOps) || this.groundOps.phase !== 'parked') return
    const place = this.place
    const route = planTaxiRoute(place, this.aircraftId)
    this.gatePositioning = false
    this.gateRoute = route
    this.traffic = new GroundTraffic(route)
    this.services = newTurnaround(this.aircraftId, 'docked')
    this.loading = null
    this.loadDirty = true
    this.groundOps = new GroundOps(route, getAircraft(this.aircraftId).takeoffFlaps, this.services !== null)
    this.cabin = { battery: false, beacon: false, seatbelt: false }
    this.parkingBrake = true
    useGroundStore.getState().setRoute(route)
    useAutopilotStore.setState({ message: 'At the stand: bring the jet bridge or the stairs, open the doors and board the passengers' })
  }

  /**
   * In a gate-to-gate mission, the touchdown at the destination hands the ground panel over from the departure to the arrival: vacate the
   * runway, taxi to the stand, park, then the bridge and the deplaning. The mission is over when the passengers are off.
   */
  private watchGateArrival(): void {
    if (!this.job?.mission?.gate || this.gateArrival) return
    const s = this.physics.state
    if (!s.onGround && s.heightAboveGround > 30) this.gateAirborne = true
    if (!(this.gateAirborne && s.onGround && s.groundSpeed > 5)) return
    const end = runwayLandedOn(s.position.x, s.position.z, s.headingDeg)
    if (!end || end.airport.id !== this.job.toId) return
    const route = planArrivalRoute({ airportId: end.airport.id, runwayEnd: end.designator }, this.aircraftId)
    const full = defaultLoading(this.aircraftId)
    // Arrives loaded; the passengers come off at the gate (the target is an empty cabin, or the deplaning would find nothing to do).
    this.services = full ? new ServicesClass(this.aircraftId, full, 'retracted', { target: { pax: 0 }, switchesOn: true }) : null
    this.loading = this.services ? null : this.loading
    this.groundOps = new ArrivalOps(route, this.services !== null)
    this.gateRoute = null
    this.traffic = null
    this.pushback = null
    this.parkingBrake = false
    this.gateArrival = true
    useGroundStore.getState().setRoute(route)
  }

  /** Whether the fighter's flaps were on AUTO at the last step (to say when the pilot takes them over or hands them back). */
  private flapsWereAuto = true

  private announceFlapMode(): void {
    if (!this.keyboard.flapsWithGear) return
    const auto = this.keyboard.flapsAuto
    if (auto === this.flapsWereAuto) return
    this.flapsWereAuto = auto
    useAutopilotStore.setState({ message: auto ? 'Flaps: auto with the gear' : 'Flaps: manual (the gear lever puts them back on auto)' })
  }

  /** The flight is civil flying (a commercial job or a civil mission): the pilot's airline pays its perks on it. */
  private get airlineFlight(): boolean {
    return this.mode === 'job' && jobHasPerks(this.job)
  }

  /** The job with the extra time the pilot's airline gives on a civil job's clock. */
  private jobWithPerks(): Job | null {
    return this.mode === 'job' ? withAirlineTime(useCareerStore.getState().progress, this.job) : this.job
  }

  /** XP the flight has paid so far (its logbook line shows the total). */
  private flightXp = 0
  /** A task, mission or race result has been paid to the career. */
  private resultPaid = false

  /** Pay XP to the career as it is earned (a minute in the air, a landing, a task done), not at the end of the flight. */
  private payLiveXp(): void {
    const piece = this.recorder.checkpoint('Free flight')
    if (piece) this.flightXp += useCareerStore.getState().flight({ ...piece, commercial: this.airlineFlight }).xpGained
    // A task, mission or race is paid the moment its result is known, not when the results screen closes.
    if (this.challenge.result && !this.resultPaid) this.payResult()
  }

  /** The XP of a finished race, mission or task, paid once. */
  private payResult(): void {
    this.resultPaid = true
    const result = this.challenge.result
    if (!result) return
    const race = this.job?.race
    if (race) {
      const finished = result.outcome === 'success'
      const career = useCareerStore.getState()
      career.race({ kind: race.kind, key: race.key, aircraft: this.aircraftId, finished, place: finished && race.rivals.length ? 1 : null, score: finished ? result.score : 0 })
      if (finished && race.league) void career.submitLeague(race.key, leagueScore(result.timeSec, race.parTime))
    }
    const plan = this.job?.mission
    // A forfeited free-flight task costs nothing.
    if (plan && !(plan.free && result.outcome !== 'success')) {
      useCareerStore.getState().mission({
        kind: plan.kind,
        id: plan.id,
        title: plan.title,
        aircraft: this.aircraftId,
        score: result.score,
        success: result.outcome === 'success',
        night: currentTimeOfDay() === 'night',
      })
    }
    if (this.mode === 'job' && result.outcome === 'success') this.recorder.markJobDone()
    // The landing that ends a long-haul flight pays as a mission: the scheduled service as an airline flight, the charter as a VIP charter.
    const arrived = useLongHaul.getState().arrival
    if (arrived && !plan && result.outcome === 'success') {
      useCareerStore.getState().mission({
        kind: arrived.plan.kind === 'airline' ? 'airlinePassenger' : 'vipCharter',
        id: arrived.plan.id,
        title: arrived.plan.title,
        aircraft: this.aircraftId,
        score: result.score,
        success: true,
      })
    }
  }

  /** Give up a free-flight task (the results screen follows; nothing is lost). */
  forfeit(): void {
    this.challenge.forfeit?.()
  }

  /** Hand the flight to the career (once) when it ends, is restarted or is left. */
  private commitCareer(): void {
    const r = this.recorder
    if (!r.hasActivity) return
    const result = this.challenge.result
    if (result && !this.resultPaid) this.payResult()
    const title = result?.headline && this.mode !== 'freeFlight' ? result.headline : 'Free flight'
    useCareerStore.getState().flight({ ...r.summary(title, result && result.outcome === 'success' ? result.score : null), xpAlready: this.flightXp, commercial: this.airlineFlight })
    this.flightXp = 0
    this.recorder = this.newRecorder()
  }

  dispose(): void {
    if (typeof window !== 'undefined') window.removeEventListener('pagehide', this.onPageHide)
    this.commitCareer()
    this.keyboard.releaseAll()
    useBalloonStore.setState({ list: [] })
    useGroundStore.getState().setRoute(null)
    resetTelemetry()
    resetAutopilot()
  }

  /** Autopilot disconnections so far (each one sounds the disconnect warning). */
  get apDisconnects(): number {
    return this.apDisconnectCount
  }

  /** Completed lesson steps so far (0 outside Flight School). */
  get lessonStep(): number {
    return this.challenge.lessonView?.stepCounter ?? 0
  }

  /** Flight assists from settings; lessons always have them. */
  setAssists(on: boolean): void {
    this.assistsSetting = on
  }

  private get assistsActive(): boolean {
    return this.assistsSetting || LESSON_MODES.includes(this.mode)
  }

  /**
   * Tail-strike guard: on the ground and in the first metres of climb, ease
   * the stick back toward neutral as the predicted pitch (half a second
   * ahead) nears the safe pitch for the current wheel height, and push the
   * nose down past it. The tail clears more with every metre of climb.
   */
  private applyTailStrikeGuard(controls: ControlInputs): void {
    const s = this.physics.state
    const h = s.onGround ? 0 : s.heightAboveGround
    if (h > 12) return
    // Judge clearance at the wheel height expected 0.6 s from now (descending closes it).
    const limit = safePitchAtHeight(this.technique, h + Math.min(0, s.verticalSpeed) * 0.6)
    const predicted = s.pitchDeg + s.angularVelocity.x * RAD2DEG * 0.5
    const allowed = (limit - predicted) * 0.35
    if (controls.pitch > allowed) controls.pitch = Math.max(-1, allowed)
  }

  /**
   * Lesson approach flare assist: near the runway, add a little nose-up when
   * sinking faster than 2 m/s, and ignore back pressure once the descent has
   * stopped so the aircraft cannot balloon and drop in. The pilot still flies
   * the flare; this only trims the extremes.
   */
  private applyFlareAssist(controls: ControlInputs): void {
    const s = this.physics.state
    const h = s.heightAboveGround
    if (!this.approachPhase) return
    // On the runway the aircraft's derotation law lowers the nose (AircraftPhysics).
    if (s.onGround) return
    if (h > this.technique.flareHeight) return
    // Sink rate allowed for this height: about 2.4 m/s at the flare height, 0.8 m/s at the runway.
    const allowed = -(0.8 + (1.6 * h) / this.technique.flareHeight)
    if (s.verticalSpeed > -0.3) controls.pitch = Math.min(controls.pitch, 0)
    else if (s.verticalSpeed < allowed) {
      controls.pitch = Math.max(controls.pitch, Math.min(1, (allowed - s.verticalSpeed) * this.flareAssistGain))
    }
  }

  /**
   * Lesson approach autothrust: hold the approach speed with the throttle
   * (as airliners do on final), then close it at flare height. The keyboard
   * lever follows, so the pilot takes over seamlessly on the ground.
   */
  private applyApproachAutothrust(controls: ControlInputs, dt: number): void {
    const s = this.physics.state
    if (!this.approachPhase || s.onGround || this.landed) {
      if (s.onGround) this.landed = true
      return
    }
    const t = this.technique
    if (this.flared || s.heightAboveGround < t.flareHeight) {
      // Once the flare starts the throttle stays closed, even if the aircraft floats back up.
      this.flared = true
      controls.throttle = 0
    } else {
      const error = t.approachSpeed - s.airspeed
      this.autothrustIntegral = Math.max(-0.5, Math.min(0.5, this.autothrustIntegral + error * dt * 0.01))
      controls.throttle = Math.max(0, Math.min(1, this.autothrustBase + error * 0.08 + this.autothrustIntegral))
    }
    this.keyboard.setThrottle(controls.throttle)
  }

  /**
   * Autopilot and autothrust from the panel selections. Engaging is refused on
   * (or just above) the ground; the stick keys, the throttle keys, a stall or
   * touching down disconnect them, with the reason shown on the panel.
   */
  private applyAutopilot(controls: ControlInputs, dt: number): void {
    const store = useAutopilotStore.getState()
    const s = this.physics.state
    let ap = store.ap
    let athr = store.athr
    let message = store.message
    if (ap && !this.apActive && (s.onGround || s.heightAboveGround < AP_MIN_HEIGHT)) {
      ap = false
      message = 'AP needs 100 ft above the ground'
    }
    if (athr && !this.athrActive && s.onGround) {
      athr = false
      message = 'A/THR is not available on the ground'
    }
    if (ap && this.apActive) {
      const reason =
        Math.abs(controls.pitch) > PILOT_OVERRIDE || Math.abs(controls.roll) > PILOT_OVERRIDE
          ? 'pilot input'
          : s.onGround || s.crashed
            ? 'on the ground'
            : s.stalled
              ? 'stall'
              : null
      if (reason) {
        ap = false
        message = `AP OFF: ${reason}`
      }
    }
    if (athr && this.athrActive) {
      if (Math.abs(controls.throttle - this.athrThrottle) > THROTTLE_OVERRIDE) {
        athr = false
        message = 'A/THR OFF: throttle moved'
      } else if (s.onGround || s.crashed) {
        athr = false
        message = 'A/THR OFF: on the ground'
      }
    }
    if (ap !== store.ap || athr !== store.athr || message !== store.message) {
      useAutopilotStore.setState({ ap, athr, message })
    }
    if (this.apActive && !ap) {
      this.apDisconnectCount++
      clearDialed(['headingDeg', 'altitude', 'verticalSpeed'])
      // Let go trimmed: the stick the autopilot was holding (last applied) moves into the trim.
      this.handOverTrimmed(s.controls.pitch, s.controls.trim)
    }
    if (this.athrActive && !athr) clearDialed(['speed'])
    this.apActive = ap
    this.athrActive = athr

    const out = this.autopilot.apply(s, { ap, athr, vertical: store.vertical, targets: store.targets }, controls, dt)
    if (ap && (out.vertical !== store.vertical || out.annunciation !== store.annunciation)) {
      useAutopilotStore.setState({ vertical: out.vertical, annunciation: out.annunciation })
    }
    if (athr) {
      this.keyboard.setThrottle(controls.throttle)
      this.athrThrottle = controls.throttle
    }
  }

  /**
   * Hand over trimmed when an automatic system lets go of the stick: on the
   * trainer the stick it held moves into the trim lever, so the elevator stays
   * put; a fly-by-wire jet holds its path and bank by itself with the stick neutral.
   */
  private handOverTrimmed(stick: number, trim: number): void {
    const cfg = getAircraftConfig(this.aircraftId)
    if (cfg.fbw) return
    this.keyboard.setTrim(trim + (stick * cfg.surfaces.elevatorMax) / cfg.surfaces.trimRange)
  }

  /**
   * Disengaged holds keep their target on what the aircraft is doing, so
   * engaging holds the current speed, heading and altitude. A target the
   * pilot has dialled stays put.
   */
  private syncAutopilotTargets(): void {
    const store = useAutopilotStore.getState()
    const s = this.physics.state
    const current: AutopilotTargets = {
      speed: s.airspeed,
      headingDeg: s.headingDeg,
      altitude: s.altitude,
      verticalSpeed: s.verticalSpeed,
    }
    const following: Record<TargetField, boolean> = {
      speed: !store.athr,
      headingDeg: !store.ap,
      altitude: !store.ap,
      verticalSpeed: !store.ap || store.vertical !== 'VS',
    }
    let next: AutopilotTargets | null = null
    for (const field of Object.keys(current) as TargetField[]) {
      if (!following[field] || store.dialed[field]) continue
      if (Math.abs(current[field] - store.targets[field]) < TARGET_SYNC_EPS[field]) continue
      next ??= { ...store.targets }
      next[field] = current[field]
    }
    if (next) useAutopilotStore.setState({ targets: next })
  }

  /** Career missions and races, and every online mode, are flown by hand: no autopilot, auto take-off, fly-to or autoland. */
  get automationBlocked(): boolean {
    return (this.mode === 'job' && (!!this.job?.mission || !!this.job?.race)) || inMultiplayer()
  }

  /** In a career mission every press of an autopilot key or button is swallowed, with a word to say why. */
  private refuseAutomation(): void {
    const store = useAutopilotStore.getState()
    const pressed =
      store.ap ||
      store.athr ||
      store.takeoffRequests !== this.takeoffRequestsSeen ||
      store.navRequests !== this.navRequestsSeen ||
      store.assistRequests !== this.assistRequestsSeen ||
      store.autolandRequests !== this.autolandRequestsSeen ||
      store.carrierRequests !== this.carrierRequestsSeen
    this.takeoffRequestsSeen = store.takeoffRequests
    this.navRequestsSeen = store.navRequests
    this.assistRequestsSeen = store.assistRequests
    this.autolandRequestsSeen = store.autolandRequests
    this.carrierRequestsSeen = store.carrierRequests
    if (pressed) useAutopilotStore.setState({ ap: false, athr: false, message: 'The autopilot is off in career missions, races and online: fly it by hand' })
  }

  /** A press of the landing-assist key: engage it on the runway ahead, or cancel it. */
  private handleAssistRequest(): void {
    const store = useAutopilotStore.getState()
    const plain = store.assistRequests !== this.assistRequestsSeen
    const auto = store.autolandRequests !== this.autolandRequestsSeen
    const carrier = store.carrierRequests !== this.carrierRequestsSeen
    if (!plain && !auto && !carrier) return
    this.assistRequestsSeen = store.assistRequests
    this.autolandRequestsSeen = store.autolandRequests
    this.carrierRequestsSeen = store.carrierRequests
    if (this.landingAssist.active) {
      this.stopAssist(this.landingAssist.autoland ? 'Autoland off' : 'Landing assist off')
      return
    }
    const s = this.physics.state
    if (carrier) {
      // Carrier landing: an autoland on the nearest carrier deck ahead (never a runway), caught by the wires.
      const refusal = this.engageCarrierLanding(s)
      if (refusal) useAutopilotStore.setState({ message: refusal })
      else this.assistStarted()
      return
    }
    // The runway the pilot chose wins whenever it is the one ahead.
    const refusal = this.landingAssist.engage(s, getRunwayEnd(this.place.airportId, this.place.runwayEnd), auto && !plain)
    if (refusal) {
      useAutopilotStore.setState({ message: refusal })
      return
    }
    this.assistStarted()
  }

  /** Engage an autoland on the carrier deck ahead; returns why it cannot, or null when engaged. */
  private engageCarrierLanding(s: AircraftState): string | null {
    const info = getAircraft(this.aircraftId)
    if (info.minDeck === undefined) return 'Carrier landing: this aircraft cannot land on a ship'
    const { x, y, z } = s.position
    let best: { end: RunwayEnd; distance: number } | null = null
    for (const a of AIRPORTS) {
      if (a.class !== 'carrier') continue
      for (const end of runwayEnds(a)) {
        const g = approachGuidance(x, y, z, s.headingDeg, { prefer: end, minLength: info.minRunway, minDeckLength: info.minDeck })
        if (g && g.end === end && (!best || g.distance < best.distance)) best = { end, distance: g.distance }
      }
    }
    if (!best) return 'Carrier landing: no carrier ahead (fly towards one, within 8 nm)'
    return this.landingAssist.engage(s, best.end, true)
  }

  /** The landing assist (or autoland) has just engaged: it takes the stick and throttle, in the landing configuration. */
  private assistStarted(): void {
    const s = this.physics.state
    // The assist flies the stick and throttle itself; the autopilot and autothrust drop out.
    useAutopilotStore.setState({ ap: false, athr: false, message: null, assist: this.landingAssist.view, nav: null })
    this.apActive = false
    this.athrActive = false
    this.assistThrottle = s.controls.throttle
    // Landing configuration: gear down and landing flaps, left set when it hands over.
    this.keyboard.setGear(1)
    this.keyboard.setFlaps(getAircraft(this.aircraftId).landingFlaps)
  }

  /** A press of the fly-to key (7): start towards the chosen airport, or cancel. */
  private handleNavRequest(): void {
    const store = useAutopilotStore.getState()
    if (store.navRequests === this.navRequestsSeen) return
    this.navRequestsSeen = store.navRequests
    if (this.navigator.active) {
      this.stopNav('Fly to off')
      return
    }
    const s = this.physics.state
    if (!store.navTarget) {
      useAutopilotStore.setState({ message: 'Fly to: choose an airport in the autopilot panel first' })
      return
    }
    const prefer = getRunwayEnd(this.place.airportId, this.place.runwayEnd)
    const refusal = this.navigator.engage(s, store.navTarget, prefer)
    if (refusal) {
      useAutopilotStore.setState({ message: refusal })
      return
    }
    const t = this.navigator.targets
    useAutopilotStore.setState({
      ap: true,
      athr: true,
      vertical: 'ALT',
      message: null,
      nav: this.navigator.view,
      targets: { ...store.targets, headingDeg: t.headingDeg, speed: t.speed, altitude: t.altitude },
      dialed: { ...store.dialed, headingDeg: true, speed: true, altitude: true },
    })
  }

  private stopNav(message: string): void {
    this.navigator.cancel()
    useAutopilotStore.setState({ nav: null, message })
  }

  /** Fly to: sets the autopilot's heading, altitude and speed; hands over to the landing assist (or autoland) at the approach. */
  private applyNav(): void {
    if (!this.navigator.active) return
    const store = useAutopilotStore.getState()
    const s = this.physics.state
    // The pilot took the autopilot back (stick, throttle or a stall), or the ground came up.
    if (!store.ap || s.crashed || s.onGround) {
      this.stopNav('Fly to off')
      return
    }
    const event = this.navigator.update(s, s.simTime, (end) => {
      const refusal = this.landingAssist.engage(s, end, store.navAutoland)
      if (refusal) return false
      this.assistStarted()
      return true
    })
    if (event === 'missed') {
      this.stopNav('Fly to: could not set up the approach (too high or too close): you have the autopilot, descend earlier and try again')
      return
    }
    if (event === 'engageAssist') {
      useAutopilotStore.setState({ message: store.navAutoland ? 'Autoland engaged' : 'Landing assist engaged' })
      return
    }
    const t = this.navigator.targets
    const cur = store.targets
    if (Math.abs(t.headingDeg - cur.headingDeg) > 0.3 || Math.abs(t.altitude - cur.altitude) > 1 || Math.abs(t.speed - cur.speed) > 0.2) {
      useAutopilotStore.setState({ targets: { ...cur, headingDeg: t.headingDeg, altitude: t.altitude, speed: t.speed }, nav: this.navigator.view ? { ...this.navigator.view } : null })
    } else if (this.navigator.view) {
      useAutopilotStore.setState({ nav: { ...this.navigator.view } })
    }
  }

  /** A press of the auto take-off key (8): start on the runway the aircraft stands on, or cancel. */
  private handleTakeoffRequest(): void {
    const store = useAutopilotStore.getState()
    if (store.takeoffRequests === this.takeoffRequestsSeen) return
    this.takeoffRequestsSeen = store.takeoffRequests
    if (this.autoTakeoff.active) {
      this.stopTakeoff('Auto take-off off')
      return
    }
    const s = this.physics.state
    // A climb altitude the pilot has dialled is used; otherwise 1,500 m above the field.
    const refusal = this.autoTakeoff.engage(s, store.dialed.altitude ? store.targets.altitude : 0)
    if (refusal) {
      useAutopilotStore.setState({ message: refusal })
      return
    }
    this.parkingBrake = false
    useAutopilotStore.setState({ ap: false, athr: false, message: null, takeoff: this.autoTakeoff.view })
    this.apActive = false
    this.athrActive = false
    this.takeoffThrottle = this.physics.state.controls.throttle
    this.keyboard.setThrottle(1)
  }

  private stopTakeoff(message: string): void {
    this.autoTakeoff.cancel()
    this.apDisconnectCount++
    useAutopilotStore.setState({ takeoff: null, message })
  }

  /** Auto take-off: roll, rotate, climb, then the autopilot takes over. The stick or the throttle lever cancels it. */
  private applyAutoTakeoff(controls: ControlInputs): void {
    const s = this.physics.state
    if (Math.abs(controls.pitch) > PILOT_OVERRIDE || Math.abs(controls.roll) > PILOT_OVERRIDE) {
      this.stopTakeoff('Auto take-off off: pilot input')
      return
    }
    if (Math.abs(controls.throttle - this.takeoffThrottle) > THROTTLE_OVERRIDE) {
      this.stopTakeoff('Auto take-off off: throttle moved')
      return
    }
    if (s.crashed) {
      this.stopTakeoff('Auto take-off off')
      return
    }
    const event = this.autoTakeoff.update(s, controls)
    this.keyboard.setThrottle(controls.throttle)
    this.takeoffThrottle = controls.throttle
    this.keyboard.setGear(controls.gear)
    this.keyboard.setFlaps(controls.flaps)
    useAutopilotStore.setState({ takeoff: this.autoTakeoff.view })
    if (event === 'handover') {
      const h = this.autoTakeoff.handover
      const store = useAutopilotStore.getState()
      store.setTarget('headingDeg', h.headingDeg)
      store.setTarget('speed', h.speed)
      store.setTarget('altitude', h.altitude)
      useAutopilotStore.setState({ takeoff: null, ap: true, athr: true, vertical: 'ALT', message: 'Auto take-off complete: autopilot climbing' })
    }
  }

  /**
   * Let go of the controls: the stick the assist last held (by default, the
   * one applied on the previous step) moves into the trim, and the speed brake
   * switch is left in.
   */
  private stopAssist(message: string, held: { pitch: number; trim: number } = this.physics.state.controls): void {
    this.handOverTrimmed(held.pitch, held.trim)
    this.keyboard.setSpeedbrake(0)
    this.landingAssist.cancel()
    this.apDisconnectCount++
    useAutopilotStore.setState({ assist: null, message })
  }

  /**
   * Landing assist: lines up with the runway and the glide path, then lets go
   * with the aircraft trimmed and the levers where it left them. The stick or
   * throttle keys, or touching the ground, cancel it.
   */
  private applyLandingAssist(controls: ControlInputs, dt: number): void {
    const s = this.physics.state
    if (Math.abs(controls.pitch) > PILOT_OVERRIDE || Math.abs(controls.roll) > PILOT_OVERRIDE) {
      this.stopAssist('Landing assist off: pilot input')
      return
    }
    if (Math.abs(controls.throttle - this.assistThrottle) > THROTTLE_OVERRIDE) {
      this.stopAssist('Landing assist off: throttle moved')
      return
    }
    // (Autoland lands: it flies on through the touchdown and the rollout.)
    if (s.crashed || (s.onGround && !this.landingAssist.autoland)) {
      this.stopAssist('Landing assist off: on the ground')
      return
    }
    const runway = this.landingAssist.view?.runway ?? ''
    // Keep asking for the landing configuration: gear and flaps refused while too fast come
    // out once the speed is down (the keyboard levers follow what the aircraft accepted).
    controls.gear = 1
    controls.flaps = getAircraft(this.aircraftId).landingFlaps
    this.keyboard.setGear(1)
    this.keyboard.setFlaps(controls.flaps)
    const event = this.landingAssist.update(s, controls, dt)
    this.keyboard.setThrottle(controls.throttle)
    this.assistThrottle = controls.throttle
    if (event === 'goAround') {
      useAutopilotStore.setState({ message: 'Unstable approach: going around' })
    } else if (event === 'stable') {
      this.stopAssist(`Stable at 100 ft on ${runway}: flare and land, you have control`, controls)
    } else if (event === 'goAroundDone') {
      this.stopAssist('Go-around complete: you have control. Press 0 to try again', controls)
    } else if (event === 'touchdown') {
      if (this.landingAssist.autoland) this.recorder.markAutoland()
      useAutopilotStore.setState({ message: `Touchdown on ${runway}` })
    } else if (event === 'landed') {
      this.stopAssist(`Autoland complete on ${runway}: stopped, parking brake set`, controls)
      this.parkingBrake = true
    }
  }

  /** The fighter pilot under g (the G-LOC setting): what they see and hear, and how much of their input still reaches the controls. */
  private applyGLoad(controls: ControlInputs, dt: number): void {
    const state = this.physics.state
    if (!glocRule().on || !isFighter(this.aircraftId) || state.crashed) {
      fxBus.passedOut = false
      if (this.g.strain > 0 || this.g.red > 0 || this.g.phase !== 'awake') this.clearGLoad()
      return
    }
    stepG(this.g, state.gForce, dt)
    fxBus.passedOut = this.g.phase === 'out'
    gEffects(this.g, fxBus.g)
    const k = controlAuthority(this.g)
    if (k >= 1) {
      this.gThrottle = controls.throttle
      return
    }
    // Slack on the stick, the throttle where it was left; coming round, the inputs arrive weak and late.
    const lag = 1 - Math.exp(-dt / (0.1 + 1.2 * (1 - k)))
    for (const axis of ['pitch', 'roll', 'yaw'] as const) {
      this.gStick[axis] += (controls[axis] * k - this.gStick[axis]) * lag
      controls[axis] = this.gStick[axis]
    }
    controls.throttle = this.gThrottle + (controls.throttle - this.gThrottle) * k
  }

  private clearGLoad(): void {
    this.g = newGState()
    this.gStick = { pitch: 0, roll: 0, yaw: 0 }
    Object.assign(fxBus.g, { grey: 0, tunnel: 0, black: 0, red: 0, blur: 0, muffle: 0 })
  }

  private readonly stepOnce = (dt: number): void => {
    const controls = this.keyboard.update(dt)
    this.applyGLoad(controls, dt)
    if (this.launchArmed) {
      // It leaves the ground only at the end of the deck: until the last 8 m the stick stays as the pilot has it, then the nose is brought up.
      const st = this.physics.state
      const ship = carrierAt(st.position.x, st.position.z, 300)
      if (!ship) this.launchArmed = false
      else {
        // Along the direction of the launch (the ship's heading, or the other way when launching from the bow end).
        const d = headingVector(getRunwayEnd(this.place.airportId, this.place.runwayEnd).headingDeg)
        const along = (st.position.x - ship.deckCenter.x) * d.x + (st.position.z - ship.deckCenter.z) * d.z
        if (along >= CARRIER_DECK.length / 2 - LAUNCH_EDGE_LEAD) {
          this.launchArmed = false
          this.launchAssistUntil = st.simTime + LAUNCH_ASSIST_SECONDS
        }
      }
    }
    if (this.launchAssistUntil !== null) {
      // The pilot can take over at any time by pushing the stick forward; otherwise it holds the nose up until the aircraft is flying.
      if (this.physics.state.simTime > this.launchAssistUntil || controls.pitch < -PILOT_OVERRIDE) this.launchAssistUntil = null
      else controls.pitch = Math.max(controls.pitch, LAUNCH_PITCH)
    }
    this.longHaulTick(dt)
    this.clockTick(dt)
    this.recorder.update(this.physics.state, dt)
    this.watchGatePositioning()
    this.watchGateArrival()
    this.announceFlapMode()
    this.payLiveXp()
    this.handleGroundKeys()
    this.runServices(dt)
    if (this.parkingBrake) controls.brakes = 1
    else if (this.catapult?.phase === 'firing') controls.brakes = 0
    if (this.automationBlocked) this.refuseAutomation()
    else {
      this.handleTakeoffRequest()
      this.handleNavRequest()
      this.handleAssistRequest()
      this.applyNav()
    }
    if (this.autoTakeoff.active) this.applyAutoTakeoff(controls)
    else if (this.landingAssist.active) this.applyLandingAssist(controls, dt)
    else this.applyAutopilot(controls, dt)
    const approach = this.challenge.approachAssists === true
    if (approach && !this.approachPhase) {
      // Entering the approach (from the start of a landing lesson, or after a circuit's
      // final turn): the approach autothrust starts from the throttle the pilot has set.
      this.landed = false
      this.flared = false
      this.autothrustIntegral = 0
      this.autothrustBase = this.physics.state.controls.throttle
    }
    this.approachPhase = approach
    this.applyFlareAssist(controls)
    // The tail-strike guard has the final say over pitch.
    if (this.assistsActive) this.applyTailStrikeGuard(controls)
    // The landing assist runs its own autothrust; the lesson's would fight it.
    if (!this.landingAssist.active) this.applyApproachAutothrust(controls, dt)
    if (this.tug) this.runTug(dt)
    if (this.pushback) {
      const cmd = this.pushback.update(dt, this.physics.state.headingDeg)
      this.physics.setTug(cmd.speed, cmd.yawRate)
      controls.brakes = 0
      controls.throttle = 0
      // Pushed: the tug lets go and drives off, and the brake is set.
      if (this.pushback.done) this.finishPushback()
    }
    this.physics.setControls(controls)
    this.applyWind(this.physics.state.simTime, dt)
    if (!this.physics.state.crashed) this.captureMotion()
    this.physics.step()
    const prev = this.physics.previousState
    if (this.physics.state.onGround && !prev.onGround) {
      this.lastTouchdown = { sink: Math.max(0, -prev.verticalSpeed), simTime: this.physics.state.simTime }
    }
    this.keyboard.syncGear(this.physics.state.controls.gear)
    this.updateArrestingGear(dt)
    this.updateBalloons()
    this.updatePlayZone(dt)
    this.updateCatapultSpot(dt)
    this.answerSpot()
    this.updateCatapult(dt)
    this.updateStrike(dt)
    this.challenge.update(this.physics.state, dt)
    this.updateMissionExtras()
  }

  private dropRequestsSeen = useDropStore.getState().requests

  /** The drop key (water or supplies over a drop zone), and the messages a mission stage leaves when it finishes. */
  private updateMissionExtras(): void {
    const store = useDropStore.getState()
    if (store.requests !== this.dropRequestsSeen) {
      this.dropRequestsSeen = store.requests
      const msg = this.physics.state.onGround ? 'Drop in the air, over the drop zone' : this.challenge.drop?.()
      if (msg) useAutopilotStore.setState({ message: msg })
    }
    const dropped = this.challenge.takeDropped?.()
    if (dropped) pushDroppedLoad({ ...dropped, vx: this.physics.state.velocity.x, vz: this.physics.state.velocity.z })
    const notice = this.challenge.takeNotice?.()
    if (notice) useAutopilotStore.setState({ message: notice })
  }

  /** The strike run's practice range: the target and the munitions, or null outside one. */
  private strike: StrikeRange | null = null
  private strikeReleasesSeen = 0

  private startStrikeRange(mode: GameMode): void {
    const plan = mode === 'job' ? this.job?.mission : undefined
    // The target: the strike stage, or on a strike run planned before the range existed, its first fly-over point.
    const stage = plan?.stages.find((st) => st.type === 'strike') ?? (plan?.kind === 'strikeRun' ? plan.stages.find((st) => st.type === 'reach') : undefined)
    this.strike = stage ? new StrikeRange({ x: stage.x, z: stage.z }, (x, z) => this.terrain.heightAt(x, z)) : null
    this.strikeReleasesSeen = useStrikeStore.getState().releaseRequests
    setStrikeShots([])
    useStrikeStore.setState({ range: this.strike ? { target: this.strike.target, munitions: this.strike.munitions, destroyed: false } : null })
  }

  /** Key U releases a munition (in the air only); the munitions fall, and a burst near the target destroys it. */
  private updateStrike(dt: number): void {
    const range = this.strike
    if (!range) return
    const s = this.physics.state
    const store = useStrikeStore.getState()
    if (store.releaseRequests !== this.strikeReleasesSeen) {
      this.strikeReleasesSeen = store.releaseRequests
      if (s.onGround || s.crashed) useAutopilotStore.setState({ message: 'Release the munitions in the air, over the range' })
      else if (range.munitions === 0) useAutopilotStore.setState({ message: 'No munitions left' })
      else {
        const q = s.orientation
        const nose = { x: -2 * (q.x * q.z + q.w * q.y), y: -2 * (q.y * q.z - q.w * q.x), z: -(1 - 2 * (q.x * q.x + q.y * q.y)) }
        // Released from just below the fuselage.
        if (range.release({ x: s.position.x, y: s.position.y - 2, z: s.position.z }, s.velocity, nose)) emitCombat({ kind: 'launchMine' })
      }
    }
    for (const e of range.step(dt)) {
      if (e.type === 'burst') emitCombat({ kind: e.hit ? 'explosionEnemy' : 'missileHitEnemy', at: e.at })
      if (e.type === 'destroyed') useAutopilotStore.setState({ message: 'Target destroyed: return to base' })
      else if (e.type === 'burst' && !e.hit) {
        const miss = Math.round(Math.hypot(e.at.x - range.target.x, e.at.z - range.target.z))
        useAutopilotStore.setState({ message: `Missed by ${miss} m (${range.munitions} left)` })
      }
    }
    const v = range.view()
    setStrikeShots(v.shots)
    const shown = store.range
    if (!shown || shown.munitions !== v.munitions || shown.destroyed !== v.destroyed) {
      useStrikeStore.setState({ range: { target: range.target, munitions: v.munitions, destroyed: v.destroyed } })
    }
    this.challenge.setStrike?.({ destroyed: v.destroyed, outOfMunitions: v.outOfMunitions })
  }

  /** The pilot calls for the shot: with full power the shuttle takes the aircraft down the track to a speed that is safely flying. */
  private fireCatapult(): void {
    const cat = this.catapult
    if (!cat || cat.phase !== 'ready') return
    const s = this.physics.state
    if (s.controls.throttle < 0.9 || !s.engine.running) {
      useAutopilotStore.setState({ message: 'Catapult: set full throttle first' })
      return
    }
    // Launch speed: well above rotation speed, reached at the end of the track at a constant pull.
    cat.speed = getAircraft(this.aircraftId).speeds.rotate * 1.18
    cat.accel = (cat.speed * cat.speed) / (2 * CATAPULT.length)
    cat.phase = 'firing'
    this.parkingBrake = false
    const end = getRunwayEnd(this.place.airportId, this.place.runwayEnd)
    fxBus.catapult = { firedAt: performance.now(), x: cat.startX, z: cat.startZ, headingDeg: end.headingDeg, length: CATAPULT.length }
    useAutopilotStore.setState({ message: 'Launch!' })
  }

  /** While the shuttle pulls: constant acceleration along the deck until launch speed or the end of the track. */
  private updateCatapult(dt: number): void {
    const cat = this.catapult
    if (!cat) return
    const s = this.physics.state
    if (cat.phase === 'ready') {
      // The shuttle holds the aircraft against full power until the shot.
      if (s.onGround) {
        s.velocity.x = 0
        s.velocity.z = 0
      }
      return
    }
    const end = getRunwayEnd(this.place.airportId, this.place.runwayEnd)
    const d = headingVector(end.headingDeg)
    const run = (s.position.x - cat.startX) * d.x + (s.position.z - cat.startZ) * d.z
    const v = s.velocity
    const speed = v.x * d.x + v.z * d.z
    if (!s.onGround || run >= CATAPULT.length || speed >= cat.speed) {
      this.catapult = null
      // Set up for launch, as a real carrier launch is: the nose comes up on its own at the end of the track.
      if (s.onGround) this.launchArmed = true
      return
    }
    v.x += d.x * cat.accel * dt
    v.z += d.z * cat.accel * dt
  }

  /**
   * Domination: the play zone is a circle round the middle of the map. An aircraft that leaves it is told to return and has ten seconds
   * before it is destroyed (the pilot then respawns, as after any death).
   */
  private zoneOutFor = 0

  private updatePlayZone(dt: number): void {
    const mp = useMultiplayerStore.getState()
    const s = this.physics.state
    if (!(this.multiplayerStart && mp.mode === 'dogfight' && mp.domination && !mp.solo) || s.crashed) {
      this.zoneOutFor = 0
      if (mp.zoneLeft !== null) useMultiplayerStore.setState({ zoneLeft: null })
      return
    }
    const out = Math.hypot(s.position.x, s.position.z) > currentDominationMap().playRadius
    this.zoneOutFor = out ? this.zoneOutFor + dt : 0
    const left = out ? Math.max(0, Math.ceil(ZONE_WARNING_S - this.zoneOutFor)) : null
    if (left !== mp.zoneLeft) useMultiplayerStore.setState({ zoneLeft: left })
    if (out && this.zoneOutFor >= ZONE_WARNING_S && !mp.pendingCrash) {
      this.zoneOutFor = 0
      useMultiplayerStore.setState({ pendingCrash: 'You left the play zone: your aircraft was destroyed', pendingDestruction: true, zoneLeft: null })
    }
  }

  /** Hot air balloons to collect for bonus XP: only in the online free-flight sky (none in the career missions). */
  private balloons: BalloonField | null = null
  private balloonsShown = -1

  private balloonsOn(): boolean {
    if (!this.multiplayerStart) return false
    const mp = useMultiplayerStore.getState()
    return mp.mode === 'free' && !mp.solo
  }

  private updateBalloons(): void {
    const on = this.balloonsOn()
    if (!on) {
      if (this.balloons) {
        this.balloons = null
        this.balloonsShown = -1
        useBalloonStore.setState({ list: [] })
      }
      return
    }
    this.balloons ??= new BalloonField(Math.random, (x, z) => this.terrain.heightAt(x, z))
    const s = this.physics.state
    // A balloon floats hundreds of metres up: only a flying aircraft can reach one.
    const got = this.balloons.update(s.position, s.simTime)
    for (let i = 0; i < got.length; i++) useCareerStore.getState().balloon(this.aircraftId)
    if (this.balloons.version !== this.balloonsShown) {
      this.balloonsShown = this.balloons.version
      useBalloonStore.setState({ list: this.balloons.balloons })
    }
  }

  /** After a landing on a carrier: in the air since it last left a deck, landed on one, and how long it has stood still there (s). */
  private deckFlying = false
  private deckLanded = false
  private deckStopFor: number | null = null

  /**
   * A landing on any carrier ends with the deck crew spotting the aircraft on the catapult: a few seconds after it has stopped it is
   * moved to the holding point of that ship's catapult with the brake held, so the next take-off is a catapult launch (full throttle,
   * then L), as after a spawn on the deck.
   */
  private updateCatapultSpot(dt: number): void {
    const s = this.physics.state
    if (!s.onGround) {
      if (this.airborneFor > 3) this.deckFlying = true
      this.deckStopFor = null
      return
    }
    const ship = carrierAt(s.position.x, s.position.z)
    if (!ship || this.catapult) {
      this.deckLanded = false
      this.deckStopFor = null
      return
    }
    if (this.deckFlying) {
      this.deckFlying = false
      this.deckLanded = true
    }
    if (!this.deckLanded) return
    // Three seconds after it has stopped (or the wire has brought it to a halt), even if the engine then pushes it on again.
    if (this.deckStopFor === null && s.groundSpeed < 1.5) this.deckStopFor = 3
    if (this.deckStopFor === null) return
    this.deckStopFor -= dt
    if (this.deckStopFor > 0) return
    this.deckLanded = false
    this.deckStopFor = null
    // Ask which catapult to spot it on; the answer is taken in the steps that follow.
    this.spotShip = ship
    const ends = runwayEnds(getAirport(ship.id)).sort((a, b) => Math.abs(((a.headingDeg - ship.headingDeg + 540) % 360) - 180) - Math.abs(((b.headingDeg - ship.headingDeg + 540) % 360) - 180))
    useCarrierStore.setState({ askSpot: true, spotEnds: ends.map((e) => e.designator), spotPick: null })
  }

  private spotShip: CarrierShip | null = null

  /** The pilot's answer to the deck crew: move to the chosen catapult, or stay put. */
  private answerSpot(): void {
    const ship = this.spotShip
    if (!ship) return
    const c = useCarrierStore.getState()
    const s = this.physics.state
    // Left the deck (or crashed) without answering: the question lapses.
    if (!carrierAt(s.position.x, s.position.z) || !s.onGround || s.crashed) {
      this.spotShip = null
      useCarrierStore.setState({ askSpot: false, spotPick: null })
      return
    }
    if (!c.spotPick) return
    const pick = c.spotPick
    this.spotShip = null
    useCarrierStore.setState({ askSpot: false, spotPick: null })
    if (pick === 'stay') return
    const end = runwayEnds(getAirport(ship.id)).find((e) => e.designator === pick.end)
    if (!end) return
    const place = { airportId: ship.id, runwayEnd: end.designator }
    this.place = place
    const simTime = s.simTime
    const spawn = this.spawnAt('freeFlight', place)
    // Port and starboard are the pilot's: launching toward the stern turns them round.
    const sign = Math.abs(((end.headingDeg - ship.headingDeg + 540) % 360) - 180) < 5 ? 1 : -1
    const off = CATAPULT_LANES[pick.lane] * sign
    spawn.position = { ...spawn.position, x: spawn.position.x + ship.left.x * off, z: spawn.position.z + ship.left.z * off }
    this.physics.reset(spawn)
    const p = this.physics.state
    p.simTime = simTime
    this.syncKeyboard()
    this.catapult = { phase: 'ready', startX: p.position.x, startZ: p.position.z, speed: 0, accel: 0 }
    this.parkingBrake = true
    this.renderState.teleportId++
    this.captureMotion()
    useAutopilotStore.setState({ message: 'Spotted on the catapult: full throttle, then press L to launch' })
  }

  /** The carrier's arresting wires: a touchdown in their zone is caught and stopped; a touchdown past them is a bolter. */
  private arrested = false
  /** In the air since it last touched a deck: the next touchdown is a landing, not a take-off roll (which must not meet the wires). */
  private carrierApproach = false
  private bolterSaid = false
  private airborneFor = 0
  private updateArrestingGear(dt: number): void {
    const s = this.physics.state
    const v = s.velocity
    // A landing needs a real flight first: well above the deck for a few seconds (not the settling of a fresh spawn, or a hop).
    if (!s.onGround) {
      this.airborneFor = s.heightAboveGround > 15 ? this.airborneFor + dt : 0
      if (this.airborneFor > 3) this.carrierApproach = true
      this.bolterSaid = false
    } else {
      this.airborneFor = 0
    }
    if (this.catapult) this.carrierApproach = false
    if (s.onGround && this.carrierApproach && !this.arrested) {
      // Whichever ship is under the wheels (not only the one the flight started on). The hook catches a wire anywhere in the zone, on
      // the touchdown or later in the roll; running out of wires at speed is a bolter.
      const ship = carrierAt(s.position.x, s.position.z)
      const speed = Math.hypot(v.x, v.z)
      if (!ship) this.carrierApproach = false
      else if (speed > ARRESTING_GEAR.minSpeed) {
        const along = (s.position.x - ship.deckCenter.x) * ship.fwd.x + (s.position.z - ship.deckCenter.z) * ship.fwd.z + CARRIER_DECK.length / 2
        if (along > ARRESTING_GEAR.from && along < ARRESTING_GEAR.to) {
          this.arrested = true
          this.carrierApproach = false
          useAutopilotStore.setState({ message: 'Wire caught: arrested landing' })
          announceCarrier('trap')
        } else if (along >= ARRESTING_GEAR.to && !this.bolterSaid) {
          this.bolterSaid = true
          useAutopilotStore.setState({ message: 'Bolter: missed the wires, throttle up and go around' })
          announceCarrier('bolter')
        }
      } else this.carrierApproach = false
    }
    if (!this.arrested) return
    if (!s.onGround || !onCarrierDeck(s.position.x, s.position.z)) {
      this.arrested = false
      return
    }
    const speed = Math.hypot(v.x, v.z)
    if (speed < 1.5) {
      v.x = 0
      v.z = 0
      this.arrested = false
      return
    }
    const k = Math.max(0, speed - ARRESTING_GEAR.decel * dt) / speed
    v.x *= k
    v.z *= k
  }

  /** N starts or stops the engines (a shutdown only when stopped on the ground), K toggles the parking brake. */
  private handleGroundKeys(): void {
    const kb = this.keyboard
    if (kb.engineToggles !== this.engineTogglesSeen) {
      this.engineTogglesSeen = kb.engineToggles
      this.toggleEngines()
    }
    if (kb.pushbackToggles !== this.pushTogglesSeen) {
      this.pushTogglesSeen = kb.pushbackToggles
      this.togglePushback()
    }
    if (kb.launchPresses !== this.launchSeen) {
      this.launchSeen = kb.launchPresses
      this.fireCatapult()
    }
    if (kb.parkingBrakeToggles !== this.parkingTogglesSeen) {
      this.parkingTogglesSeen = kb.parkingBrakeToggles
      // The shuttle holds the aircraft: only the launch lets it go.
      if (this.catapult?.phase === 'ready') return
      // The brake stays on until the turnaround is finished.
      if (!(this.parkingBrake && this.services !== null && !this.services.view.ready)) this.parkingBrake = !this.parkingBrake
    }
  }

  /** The engine switch (key N, or the start button in the cockpit): a start, an abort or a shutdown. */
  private toggleEngines(): void {
    const s = this.physics.state
    if (this.physics.engineStartProgress > 0) return this.physics.stopEngines()
    if (!s.engine.running) {
      // No fuel, no start; and a gate departure has a procedure first: the turnaround, the switches and the pushback.
      if (this.outOfFuel || this.tug !== null || this.pushback !== null) return
      const need = this.groundOps instanceof GroundOps ? this.groundOps.requirements('engines', this.services ? this.services.view : null) : []
      if (need.length > 0) return this.refuse(`Engine start: first ${need[0]}.`)
      if (this.services !== null && !this.services.view.ready) return this.refuse(`Engine start: first ${this.services.view.blocker ?? 'finish the turnaround'}.`)
      this.physics.startEngines()
    } else if (s.onGround && s.groundSpeed < 3) this.physics.stopEngines()
  }

  /** The pushback switch (key T, or the button): ask for the tug, or send it away. */
  private togglePushback(): void {
    if (this.tug || this.pushback) return this.cancelPushback()
    this.beginPushback()
  }

  /** A refused step of the procedure, said in the ground panel. */
  private refuse(text: string): void {
    if (this.groundOps instanceof GroundOps) this.groundOps.refuse(text)
    else useAutopilotStore.setState({ message: text })
  }

  /** The tug is called: only from the stand, parked and cold, with every step before it done. It drives up to the nose wheel first. */
  private beginPushback(): void {
    const s = this.physics.state
    const route = this.gateRoute
    if (!route || this.groundOps?.view.phase !== 'coldDark' || s.engine.running || this.physics.engineStartProgress > 0) return
    if (this.pushDone) return this.refuse('The aircraft has already been pushed back: start the engines (N).')
    const need = this.groundOps instanceof GroundOps ? this.groundOps.requirements('pushback', this.services ? this.services.view : null) : []
    if (need.length > 0) return this.refuse(`Pushback: first ${need[0]}.`)
    if (this.services !== null && !this.services.view.ready) return this.refuse(`Pushback: first ${this.services.view.blocker ?? 'finish the turnaround'}.`)
    this.pushGo = false
    this.tug = { stage: 'connecting', t: 0 }
  }

  /** The tug's three parts: it drives up and connects, pushes the aircraft off the stand, and disconnects and leaves. */
  private runTug(dt: number): void {
    const tug = this.tug
    if (!tug) return
    tug.t += dt
    // The guided departure: the tug is connected and waits for the pilot to release the parking brake.
    if (tug.stage === 'connecting' && tug.t >= TUG_CONNECT_S && useGroundStore.getState().guided && !this.pushGo) tug.t = TUG_CONNECT_S
    else if (tug.stage === 'connecting' && tug.t >= TUG_CONNECT_S) {
      const s = this.physics.state
      const route = this.gateRoute
      if (!route) return void (this.tug = null)
      const h = (s.headingDeg * Math.PI) / 180
      const from = { x: s.position.x - Math.sin(h) * PUSH_DISTANCE, z: s.position.z + Math.cos(h) * PUSH_DISTANCE }
      // Leave the stand towards the first waypoint that is a good way off (the first one may be beside the pushed-back spot, which says nothing of the direction).
      const ahead = route.points.slice(2).find((p) => Math.hypot(p.x - from.x, p.z - from.z) > 40) ?? route.points[2]
      this.pushback = new Pushback(pushbackTarget(s.headingDeg, from, ahead))
      this.parkingBrake = false
      tug.stage = 'pushing'
      tug.t = 0
    } else if (tug.stage === 'disconnecting' && tug.t >= TUG_LEAVE_S) {
      this.tug = null
    }
  }

  /** The push is done: the tug disconnects and drives off. */
  private finishPushback(): void {
    this.pushback = null
    this.physics.setTug(0)
    this.parkingBrake = true
    this.pushDone = true
    if (this.tug) this.tug = { stage: 'disconnecting', t: 0 }
  }

  /** The pilot calls the tug off before it has finished. */
  private cancelPushback(): void {
    this.pushback = null
    this.tug = null
    this.physics.setTug(0)
    this.parkingBrake = true
  }

  /** The turnaround's clock and commands, and the fuel the engines burn. */
  private runServices(dt: number): void {
    const s = this.physics.state
    const ctx = { parkingBrake: this.parkingBrake, engineRunning: s.engine.running, groundSpeed: s.groundSpeed }
    // Commands from the panel and the cockpit buttons: the switches work in every mode and in the air; the rest is the turnaround's.
    for (const cmd of useGroundStore.getState().drain()) {
      if (cmd.type === 'switch') {
        const on = cmd.on ?? !this.cabin[cmd.name]
        if (cmd.name === 'battery' && !on && s.engine.running) {
          if (this.groundOps instanceof GroundOps) this.groundOps.refuse('The battery stays on while the engines run.')
        } else this.cabin = { ...this.cabin, [cmd.name]: on }
      } else if (cmd.type === 'pushback') this.togglePushback()
      else if (cmd.type === 'engine') this.toggleEngines()
      else if (cmd.type === 'forfeit') this.forfeit()
      else if (cmd.type === 'brake') {
        // With the tug waiting at the nose wheel, releasing the brake is the go for the push; otherwise it is the parking brake itself.
        if (this.tug) this.pushGo = true
        else if (!(this.parkingBrake && this.services !== null && !this.services.view.ready)) this.parkingBrake = !this.parkingBrake
      }
      else if (this.services) this.services.command(cmd, ctx)
    }
    if (this.services) {
      this.services.setSwitches(this.cabin)
      if (this.services.update(dt, ctx)) this.loadDirty = true
      if (!this.services.view.ready) this.parkingBrake = true
    }
    if (s.engine.running) {
      this.burnAccum += fuelBurnKg(s.engine.thrust, dt)
      if (this.burnAccum >= 1) {
        this.burnFuel(this.burnAccum)
        this.burnAccum = 0
      }
    }
  }

  /** Hours of flying (and skipping) since take-off. */
  private clockH = 0

  /** Hours the clock has moved: the time flown, plus on a long haul the change of time zone made so far. */
  private elapsedH(): number {
    const { plan, arrival } = useLongHaul.getState()
    if (!plan || arrival || (this.mode !== 'gate' && this.mode !== 'freeFlight')) return this.clockH
    return this.clockH + (UTC_OFFSET[plan.toWorld] - UTC_OFFSET[plan.fromWorld]) * Math.min(1, this.lhFlown / plan.distanceM)
  }

  private clockTick(dt: number): void {
    // Online everyone shares one sky: its time stays as chosen.
    if (this.multiplayerStart) return
    this.clockH += dt / 3600
    const h = this.elapsedH()
    // (In steps of about half a minute: nothing needs it finer.)
    if (Math.abs(h - useClock.getState().elapsedH) > 0.008) useClock.setState({ elapsedH: h })
  }

  private lhFlown = 0
  private lhHandedOver = false

  /** Counts the distance of a long-haul flight along the great circle, honours a skip, keeps the aircraft near the origin and hands over to the destination's world. */
  private longHaulTick(dt: number): void {
    const lh = useLongHaul.getState()
    const plan = lh.plan
    const s = this.physics.state
    if (!plan || (this.mode !== 'gate' && this.mode !== 'freeFlight') || lh.arrival || this.lhHandedOver || s.crashed || s.onGround) return
    // Only the way made towards the destination counts.
    this.lhFlown = Math.max(0, this.lhFlown + alongCourse(s.velocity.x, s.velocity.z, routeNow(plan, this.lhFlown).course) * dt)
    if (Math.abs(this.lhFlown - lh.flownM) > 400) lh.setFlown(this.lhFlown)
    if (lh.skip) {
      const target = plan.distanceM - (lh.skip === 'descent' ? DESCENT_AT_M : HANDOVER_AT_M)
      if (target > this.lhFlown) {
        // The skipped stretch costs the fuel of flying it at the present speed and thrust.
        const have = (this.services ? this.services.currentLoading : this.loading)?.fuelKg ?? 0
        this.burnFuel(skipBurnKg(this.aircraftId, target - this.lhFlown, have))
        this.clockH += (target - this.lhFlown) / CRUISE_MS / 3600
        this.lhFlown = target
        useClock.setState({ elapsedH: this.elapsedH() })
      }
      lh.clearSkip()
    }
    // Floating origin: the aircraft is brought back near (0, 0) in whole 100 km steps.
    const STEP = 100_000
    const sx = Math.round(s.position.x / STEP) * STEP
    const sz = Math.round(s.position.z / STEP) * STEP
    if (Math.abs(s.position.x) > 60_000 || Math.abs(s.position.z) > 60_000) {
      for (const st of [s, this.physics.previousState]) {
        st.position.x -= sx
        st.position.z -= sz
      }
    }
    if (plan.distanceM - this.lhFlown <= HANDOVER_AT_M) {
      this.lhHandedOver = true
      const l = this.services ? this.services.currentLoading : this.loading
      saveArrival({ plan, aircraftId: this.aircraftId, fuelKg: l?.fuelKg ?? 0, pax: l?.pax ?? 0, flownM: this.lhFlown, elapsedH: this.elapsedH() })
      switchWorld(plan.toWorld, 'longHaulArrival')
    }
  }

  private burnFuel(kg: number): void {
    if (this.services) this.services.burnFuel(kg)
    else if (this.loading) this.loading = { ...this.loading, fuelKg: Math.max(0, this.loading.fuelKg - kg) }
    else return
    this.loadDirty = true
    const left = this.services ? this.services.currentLoading.fuelKg : (this.loading?.fuelKg ?? 1)
    if (left <= 0 && !this.outOfFuel) {
      this.outOfFuel = true
      this.physics.stopEngines()
    }
  }

  /** Mass and CG of the current load into the flight model. */
  private applyLoad(): void {
    const l = this.services ? this.services.currentLoading : this.loading
    if (!l) return
    const sheet = computeLoadSheet(this.aircraftId, l)
    if (sheet) this.physics.setLoad({ massKg: sheet.massKg, cgShiftM: sheet.cgShiftM })
    this.loadDirty = false
  }

  private syncKeyboard(): void {
    const c = this.physics.state.controls
    this.keyboard.reset({ throttle: c.throttle, flaps: c.flaps, trim: c.trim, gear: c.gear, speedbrake: c.speedbrake })
  }

  private captureMotion(): void {
    const l = this.lastLive
    const st = this.physics.state
    l.px = st.position.x
    l.py = st.position.y
    l.pz = st.position.z
    l.vx = st.velocity.x
    l.vy = st.velocity.y
    l.vz = st.velocity.z
    l.qx = st.orientation.x
    l.qy = st.orientation.y
    l.qz = st.orientation.z
    l.qw = st.orientation.w
  }

  /** The crash has just happened: work out what kind it was, start the wreck on its way and tell the effects. */
  private startWreck(): Wreck {
    const s = this.physics.state
    const l = this.lastLive
    const speed = Math.hypot(l.vx, l.vz)
    const size = getAircraft(this.aircraftId).geometry.length
    const airborne = l.py - Math.max(0, this.terrainTarget.heightAt(l.px, l.pz)) > Math.max(8, size * 0.3)
    const kind = airborne || this.breakup ? 'impact' : classifyCrash(s.crashReason, speed, Math.max(0, -l.vy))
    // Once the airframe separates, the camera follows the centre of the debris cloud.
    const carry = this.breakup ? Math.min(0.18, 18 / Math.max(1, Math.hypot(speed, l.vy))) : 1
    const wreck = new Wreck({
      kind,
      reason: s.crashReason,
      position: { x: l.px, y: l.py, z: l.pz },
      orientation: { x: l.qx, y: l.qy, z: l.qz, w: l.qw },
      velocity: { x: l.vx * carry, y: l.vy * carry, z: l.vz * carry },
      size,
      heightAt: (x, z) => this.terrainTarget.heightAt(x, z),
      seed: Math.round(l.px * 7 + l.pz * 13) | 0,
    })
    const e = fxBus.crash
    e.id++
    e.kind = kind
    e.breakup = this.breakup
    e.hits = 0
    e.vx = l.vx
    e.vz = l.vz
    e.x = l.px
    e.y = l.py
    e.z = l.pz
    e.speed = Math.hypot(l.vx, l.vy, l.vz)
    e.size = size
    return wreck
  }

  private syncRenderState(alpha: number): void {
    const s = this.physics.state
    const r = this.renderState
    // A crashed aircraft no longer steps, so interpolating would jitter.
    interpolatePose(this.physics.previousState, s, s.crashed ? 1 : alpha, r)
    if (this.wreck) {
      const w = this.wreck
      r.position.x = w.position.x
      r.position.y = w.position.y
      r.position.z = w.position.z
      r.orientation.x = w.orientation.x
      r.orientation.y = w.orientation.y
      r.orientation.z = w.orientation.z
      r.orientation.w = w.orientation.w
    }
    const velocity = this.wreck?.velocity ?? s.velocity
    r.velocity.x = velocity.x
    r.velocity.y = velocity.y
    r.velocity.z = velocity.z
    r.surfaces.elevator = s.surfaces.elevator
    r.surfaces.aileron = s.surfaces.aileron
    r.surfaces.rudder = s.surfaces.rudder
    r.surfaces.flaps = s.surfaces.flaps
    r.engineRpm = s.engine.rpm
    r.n1 = s.engine.n1
    r.afterburner = s.engine.afterburner
    r.gearPosition = s.gearPosition
    r.speedbrakePosition = s.speedbrakePosition
    r.thrustVector = s.thrustVector
    r.airspeed = s.airspeed
    r.onGround = s.onGround
    r.crashed = s.crashed
  }

  private publish(): void {
    const s = this.physics.state
    if (this.loadDirty) this.applyLoad()
    this.syncAutopilotTargets()
    if (this.landingAssist.active) useAutopilotStore.setState({ assist: this.landingAssist.view })
    const ground = this.groundOps
      ? this.withServices(this.groundOps.update({
            x: s.position.x,
            z: s.position.z,
            headingDeg: s.headingDeg,
            groundSpeed: s.groundSpeed,
            onGround: s.onGround,
            heightAboveGround: s.heightAboveGround,
            engineRunning: s.engine.running,
            engineStart: this.physics.engineStartProgress,
            parkingBrake: this.parkingBrake,
            flaps: s.controls.flaps,
            time: s.simTime,
            servicesReady: this.services?.view.ready,
            servicesBlocker: this.services?.view.blocker,
            pushing: this.tug !== null,
            pushbackDone: this.pushDone,
            services: this.services ? this.services.view : undefined,
            traffic: this.traffic ? this.traffic.nearestAhead(s.simTime, s.position, s.headingDeg, this.trafficScratch) : null,
            runwayBusy: this.traffic ? this.traffic.runwayBusy(s.simTime, this.trafficScratch) : false,
            loaded: this.services ? this.services.view.loading.pax > 0 && this.services.view.loading.fuelKg >= 1500 : undefined,
            servicesDone: this.services ? this.services.view.ready && this.services.view.loading.pax === 0 : undefined,
          }))
      : null
    if ((this.mode === 'gate' || this.mode === 'arrival') && this.groundOps) {
      const v = this.groundOps.view
      this.challenge.setGate?.({ phase: v.phase, deplaned: false, checklistDone: v.checklist.length > 0 && v.checklist.every((c) => c.done) })
    } else if (this.gateArrival && this.groundOps) {
      // The mission watches the arrival at the stand.
      this.challenge.setGate?.({ phase: this.groundOps.view.phase, deplaned: this.services ? this.services.view.ready && this.services.view.loading.pax === 0 : true })
    }
    publishTelemetry({
      airspeed: s.airspeed,
      groundSpeed: s.groundSpeed,
      altitude: s.altitude,
      heightAboveGround: s.heightAboveGround,
      verticalSpeed: s.verticalSpeed,
      headingDeg: s.headingDeg,
      pitchDeg: s.pitchDeg,
      bankDeg: s.bankDeg,
      angleOfAttackDeg: s.angleOfAttack * RAD2DEG,
      sideslipDeg: s.sideslip * RAD2DEG,
      gForce: s.gForce,
      throttle: s.controls.throttle,
      rpm: s.engine.rpm,
      engineRunning: s.engine.running,
      flaps: s.controls.flaps,
      flapsDeg: s.surfaces.flaps * RAD2DEG,
      brakes: s.controls.brakes,
      trim: s.controls.trim,
      stick: { pitch: s.controls.pitch, roll: s.controls.roll, yaw: s.controls.yaw },
      stallWarning: this.stallAlerts && s.stallWarning,
      stalled: this.stallAlerts && s.stalled,
      onGround: s.onGround,
      crashed: s.crashed,
      crashReason: s.crashReason,
      simTime: s.simTime,
      position: { ...s.position },
      challenge: this.challenge.progress,
      nav: this.navInfo(),
      aircraftId: this.aircraftId,
      mach: s.mach,
      n1: s.engine.n1,
      n2: s.engine.n1,
      afterburner: s.engine.afterburner,
      gearPosition: s.gearPosition,
      gearLever: s.controls.gear,
      speedbrake: s.speedbrakePosition,
      reverse: s.controls.reverse,
      lesson: this.challenge.lessonView ?? null,
      touchdown: this.lastTouchdown,
      engineStart: this.physics.engineStartProgress,
      parkingBrake: this.parkingBrake,
      loading: this.loadingView(),
      wind: { fromDeg: this.windNow.fromDeg, speed: this.windNow.speed },
      updraft: this.updraftNow,
      cabin: { ...this.cabin },
      ground,
    })
  }

  private withServices(view: import('../game/groundOps').GroundView): import('../game/groundOps').GroundView {
    const stage = this.tug
    const progress = !stage ? 0 : stage.stage === 'connecting' ? stage.t / TUG_CONNECT_S : stage.stage === 'disconnecting' ? stage.t / TUG_LEAVE_S : Math.min(1, (this.pushback?.distance ?? 0) / PUSH_DISTANCE)
    return { ...view, services: this.services ? this.services.view : null, tug: stage ? { stage: stage.stage, progress: Math.min(1, progress) } : null }
  }

  private loadingView(): import('../state/telemetry').LoadingView | null {
    const l = this.services ? this.services.currentLoading : this.loading
    if (!l) return null
    const sheet = computeLoadSheet(this.aircraftId, l)
    if (!sheet) return null
    return {
      massKg: sheet.massKg,
      fuelKg: sheet.fuelKg,
      pax: sheet.pax,
      cgPct: sheet.cgPct,
      cgInLimits: sheet.cgInLimits,
      overweight: sheet.overweight,
      rotateSpeed: sheet.rotateSpeed,
      approachSpeed: sheet.approachSpeed,
    }
  }

  private navInfo(): NavInfo {
    const s = this.physics.state
    const { x, y, z } = s.position
    const near = nearestAirport(x, z)
    const app = s.onGround ? null : approachGuidance(x, y, z, s.headingDeg)
    return {
      nearest: {
        code: near.airport.code,
        name: near.airport.name,
        distance: near.distance,
        bearingDeg: near.bearingDeg,
      },
      approach: app && {
        code: app.end.airport.code,
        runway: app.end.designator,
        distance: app.distance,
        lateral: app.lateral,
        vertical: app.vertical,
      },
    }
  }
}
