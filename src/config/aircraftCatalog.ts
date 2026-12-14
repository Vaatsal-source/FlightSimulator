/**
 * The flyable aircraft. Shared contract, owned by the orchestrator.
 *
 * - `geometry` is the PHYSICS-relevant layout in body coordinates (metres,
 *   origin at the CG, +X right wing, +Y up, +Z tail, nose along -Z). Physics
 *   uses the gear and strike points; the 3D model must put its wheels and
 *   extremities exactly there and match length/wingspan.
 * - `specs` are published figures shown in the hangar (sources noted).
 * - `speeds` drive spawns, HUD hints and instrument scales (m/s). Approach
 *   and rotation speeds are not in the sources and are estimates.
 */

import type { Vec3 } from '../simulation/types'
import { AIRCRAFT_GEOMETRY } from './aircraftGeometry'
import { FLEET_IDS, fleetInfos } from './fleetInfo'

export type AircraftId =
  | 'trainer' | 'f22' | 'a220' | 'a320' | 'a350' | 'global8000' | 'f18' | 'f35' | 'rafale' | 'mig23' | 'c17' | 'seaplane' | 'glider' | 'perlan'
  // The extra fleet (config/fleet.json): fighters, military transports, airliners and heavy airliners.
  | 'su27' | 'su30' | 'typhoon' | 'mig29' | 'f16' | 'f117' | 'mirage2000'
  | 'c130' | 'c5' | 'il76'
  | 'a321' | 'a321neo' | 'b737' | 'crj900' | 'atr72'
  | 'a330' | 'a380' | 'b747'

/** The fighters and the military transport: the Warzone fleet. Everything else is civil. */
export const MILITARY_IDS: readonly AircraftId[] = ['f22', 'f18', 'f35', 'rafale', 'mig23', 'c17', 'seaplane', 'glider', 'perlan', 'su27', 'su30', 'typhoon', 'mig29', 'f16', 'f117', 'mirage2000', 'c130', 'c5', 'il76']
/** The aircraft the Flight School coach can teach (the others need water or have no engine). */
/** The coach's lessons are tuned for the original fleet only: the extra fleet (config/fleet.json) is flown without them. */
export const noLessons = (id: AircraftId): boolean => id === 'seaplane' || id === 'glider' || id === 'perlan' || FLEET_IDS.includes(id)
export const isMilitary = (id: AircraftId): boolean => MILITARY_IDS.includes(id)
/** The fighters (afterburning jets): they get the sonic vapour cone and afterburner flames. */
export const FIGHTER_IDS: readonly AircraftId[] = ['f22', 'f18', 'f35', 'rafale', 'mig23', 'su27', 'su30', 'typhoon', 'mig29', 'f16', 'f117', 'mirage2000']
export const isFighter = (id: AircraftId): boolean => FIGHTER_IDS.includes(id)

export const AIRCRAFT_IDS: readonly AircraftId[] = ['trainer', 'f22', 'a220', 'a320', 'a350', 'global8000', 'f18', 'f35', 'rafale', 'mig23', 'c17', 'seaplane', 'glider', 'perlan', 'su27', 'su30', 'typhoon', 'mig29', 'f16', 'f117', 'mirage2000', 'c130', 'c5', 'il76', 'a321', 'a321neo', 'b737', 'crj900', 'atr72', 'a330', 'a380', 'b747']

export type EngineKind = 'piston' | 'turbofan' | 'afterburningTurbofan'

export interface AircraftGeometry {
  length: number
  wingspan: number
  height: number
  wing: { area: number; meanChord: number; span: number }
  gear: { nose: Vec3; mainLeft: Vec3; mainRight: Vec3; wheelRadius: number; retractable: boolean }
  /** Points that end the flight if they touch the ground (tail, wingtips, engine pods, propeller...). */
  strikePoints: Record<string, Vec3>
  /** Pilot eye point for the cockpit camera. */
  eyePoint: Vec3
}

export interface AircraftSpeeds {
  /** 1 g stall, clean (m/s). */
  stallClean: number
  /** Rotation speed (m/s). */
  rotate: number
  /** Final approach speed (m/s). */
  approach: number
  /** Maximum operating speed near sea level (m/s), for the airspeed scale. */
  maxOperating: number
  /** Maximum operating Mach number, if limited by Mach. */
  maxMach: number | null
}

export interface AircraftInfo {
  id: AircraftId
  name: string
  manufacturer: string
  role: string
  engineKind: EngineKind
  engines: number
  /** One-line hangar description. */
  blurb: string
  /** Published figures for the hangar card (display strings). */
  specs: { label: string; value: string }[]
  speeds: AircraftSpeeds
  /** Runway length (m) needed for a comfortable take-off at game weight; shorter runways warn. */
  minRunway: number
  /** A glider: no engine, started high in the air. */
  glider?: boolean
  /** A floatplane: it takes off from and lands on water (seaports) and cannot use a runway. */
  floats?: boolean
  /** Carrier-capable aircraft only: the deck length (m) they can take off from and land on. Absent: not for ships. */
  minDeck?: number
  /** Flap lever setting (0..1) for take-off and landing spawns. */
  takeoffFlaps: number
  landingFlaps: number
  /** Chase camera distance behind and height above the CG (m). */
  camera: { chaseDistance: number; chaseHeight: number }
  geometry: AircraftGeometry
  /** Where the figures come from. */
  sources: string[]
}

const v = (x: number, y: number, z: number): Vec3 => ({ x, y, z })

const TRAINER_GEOMETRY: AircraftGeometry = {
  length: AIRCRAFT_GEOMETRY.length,
  wingspan: AIRCRAFT_GEOMETRY.wingspan,
  height: 2.7,
  wing: { area: AIRCRAFT_GEOMETRY.wing.area, meanChord: AIRCRAFT_GEOMETRY.wing.chord, span: AIRCRAFT_GEOMETRY.wing.span },
  gear: { ...AIRCRAFT_GEOMETRY.gear, retractable: false },
  strikePoints: { ...AIRCRAFT_GEOMETRY.strikePoints },
  eyePoint: AIRCRAFT_GEOMETRY.eyePoint,
}

const BASE_AIRCRAFT: readonly AircraftInfo[] = [
  {
    id: 'trainer',
    name: 'FS-1 Trainer',
    manufacturer: 'Skybound',
    role: 'Light single-engine trainer',
    engineKind: 'piston',
    engines: 1,
    blurb: 'Forgiving piston trainer. Fits every runway on the island.',
    specs: [
      { label: 'Max take-off weight', value: '1,100 kg' },
      { label: 'Engine', value: '1 x 134 kW piston' },
      { label: 'Cruise', value: '110 kt' },
    ],
    speeds: { stallClean: 27, rotate: 28, approach: 33, maxOperating: 105, maxMach: null },
    minRunway: 500,
    minDeck: 380,
    takeoffFlaps: 1 / 3,
    landingFlaps: 1 / 3,
    camera: { chaseDistance: 14, chaseHeight: 3.5 },
    geometry: TRAINER_GEOMETRY,
    sources: ['Fictional trainer modelled on light single-engine aircraft'],
  },
  {
    id: 'f22',
    name: 'F-22 Raptor',
    manufacturer: 'Lockheed Martin',
    role: 'Fifth-generation air superiority fighter',
    engineKind: 'afterburningTurbofan',
    engines: 2,
    blurb: 'Supercruise, afterburner and thrust vectoring. Extremely agile, very fast.',
    specs: [
      { label: 'Length / span', value: '18.92 m / 13.56 m' },
      { label: 'Wing area', value: '78.04 m²' },
      { label: 'Empty / max take-off weight', value: '19,700 kg / 38,000 kg' },
      { label: 'Engines', value: '2 x F119: 120 kN dry, 160 kN with afterburner' },
      { label: 'Max speed', value: 'Mach 2.25 at altitude; supercruise Mach 1.76' },
      { label: 'Service ceiling', value: '65,000 ft' },
      { label: 'Thrust vectoring', value: '±20° pitch' },
      { label: 'g limits', value: '+9.0 / -3.0' },
    ],
    speeds: { stallClean: 62, rotate: 72, approach: 75, maxOperating: 410, maxMach: 2.25 },
    minRunway: 1200,
    minDeck: 400,
    takeoffFlaps: 1,
    landingFlaps: 1,
    camera: { chaseDistance: 26, chaseHeight: 6 },
    geometry: {
      length: 18.92,
      wingspan: 13.56,
      height: 5.08,
      wing: { area: 78.04, meanChord: 6.3, span: 13.56 },
      gear: { nose: v(0, -1.9, -6.3), mainLeft: v(-1.6, -1.9, 1.0), mainRight: v(1.6, -1.9, 1.0), wheelRadius: 0.4, retractable: true },
      strikePoints: {
        tail: v(0, -0.6, 7.5),
        leftWingtip: v(-6.78, -0.45, 3.2),
        rightWingtip: v(6.78, -0.45, 3.2),
        nose: v(0, -0.5, -9.9),
        belly: v(0, -1.0, 0),
      },
      eyePoint: v(0, 0.9, -6.0),
    },
    sources: ['https://en.wikipedia.org/wiki/Lockheed_Martin_F-22_Raptor (specifications)', 'Approach and rotate speeds, runway need: estimates'],
  },
  {
    id: 'a220',
    name: 'A220-300',
    manufacturer: 'Airbus',
    role: 'Narrow-body twin-engine airliner',
    engineKind: 'turbofan',
    engines: 2,
    blurb: 'Modern fly-by-wire narrow-body with geared turbofans. Needs a regional runway.',
    specs: [
      { label: 'Length / span', value: '38.71 m / 35.1 m' },
      { label: 'Wing area', value: '112.3 m²' },
      { label: 'Empty / max take-off weight', value: '37,080 kg / 70,900 kg' },
      { label: 'Engines', value: '2 x PW1500G, 98-108.5 kN' },
      { label: 'Cruise', value: 'Mach 0.78 typical, 0.82 max' },
      { label: 'Ceiling', value: '41,000 ft' },
      { label: 'Take-off / landing field', value: '1,900 m / 1,510 m' },
    ],
    speeds: { stallClean: 62, rotate: 72, approach: 67, maxOperating: 170, maxMach: 0.82 },
    minRunway: 1900,
    takeoffFlaps: 1 / 3,
    landingFlaps: 1,
    camera: { chaseDistance: 55, chaseHeight: 12 },
    geometry: {
      length: 38.7,
      wingspan: 35.1,
      height: 11.5,
      wing: { area: 112.3, meanChord: 3.6, span: 35.1 },
      gear: { nose: v(0, -3.3, -14.5), mainLeft: v(-3.35, -3.3, 1.5), mainRight: v(3.35, -3.3, 1.5), wheelRadius: 0.6, retractable: true },
      strikePoints: {
        tail: v(0, -1.2, 13),
        leftWingtip: v(-17.55, 0.7, 4.5),
        rightWingtip: v(17.55, 0.7, 4.5),
        leftEngine: v(-5.5, -2.7, -1.5),
        rightEngine: v(5.5, -2.7, -1.5),
        belly: v(0, -1.9, 0),
      },
      eyePoint: v(-0.5, 1.0, -15.5),
    },
    sources: ['https://en.wikipedia.org/wiki/Airbus_A220 (A220-300 specifications)', 'Approach and rotate speeds: estimates'],
  },
  {
    id: 'a320',
    name: 'A320-200',
    manufacturer: 'Airbus',
    role: 'Narrow-body short- and medium-haul airliner',
    engineKind: 'turbofan',
    engines: 2,
    blurb: 'The best-selling narrow-body: fly-by-wire, sharklets, CFM56 engines. Needs a regional runway.',
    specs: [
      { label: 'Length / span', value: '37.57 m / 35.8 m (with sharklets)' },
      { label: 'Wing area', value: '122.6 m²' },
      { label: 'Empty / max take-off weight', value: '42,600 kg / 78,000 kg' },
      { label: 'Engines', value: '2 x CFM56-5B4, 120 kN' },
      { label: 'Cruise', value: 'Mach 0.78 typical, 0.82 max (VMO 350 kt)' },
      { label: 'Ceiling', value: '39,100 ft' },
      { label: 'Take-off / landing field', value: '2,090 m / 1,500 m' },
    ],
    speeds: { stallClean: 68, rotate: 75, approach: 68, maxOperating: 180, maxMach: 0.82 },
    minRunway: 1900,
    takeoffFlaps: 1 / 3,
    landingFlaps: 1,
    camera: { chaseDistance: 54, chaseHeight: 12 },
    geometry: {
      length: 37.57,
      wingspan: 35.8,
      height: 11.76,
      wing: { area: 122.6, meanChord: 3.9, span: 35.8 },
      gear: { nose: v(0, -3.1, -11.6), mainLeft: v(-3.8, -3.1, 0.9), mainRight: v(3.8, -3.1, 0.9), wheelRadius: 0.58, retractable: true },
      strikePoints: {
        tail: v(0, -0.35, 15.4),
        leftWingtip: v(-17.9, 2.3, 5.4),
        rightWingtip: v(17.9, 2.3, 5.4),
        leftEngine: v(-5.75, -2.5, -1.8),
        rightEngine: v(5.75, -2.5, -1.8),
        belly: v(0, -1.8, 0),
      },
      eyePoint: v(-0.5, 1.0, -13.2),
    },
    sources: ['https://en.wikipedia.org/wiki/Airbus_A320_family (A320-200 specifications)', 'Approach and rotate speeds: estimates'],
  },
  {
    id: 'a350',
    name: 'A350-900',
    manufacturer: 'Airbus',
    role: 'Wide-body long-haul airliner',
    engineKind: 'turbofan',
    engines: 2,
    blurb: 'Heavy wide-body. Slow to react, long take-off roll: international airports only.',
    specs: [
      { label: 'Length / span', value: '67 m / 64.75 m' },
      { label: 'Wing area', value: '442 m²' },
      { label: 'Empty / max take-off weight', value: '115,700 kg / 283,000 kg' },
      { label: 'Engines', value: '2 x Trent XWB-84, 370 kN' },
      { label: 'Cruise', value: 'Mach 0.85 design; 903 km/h' },
      { label: 'Ceiling', value: '43,100 ft' },
      { label: 'Take-off / landing distance', value: '2,600 m / 2,000 m' },
    ],
    // Flown at MTOW (283 t), so the speeds are the heavy-weight estimates.
    speeds: { stallClean: 80, rotate: 80, approach: 76, maxOperating: 175, maxMach: 0.89 },
    minRunway: 2600,
    takeoffFlaps: 1 / 3,
    landingFlaps: 1,
    camera: { chaseDistance: 95, chaseHeight: 20 },
    geometry: {
      length: 66.8,
      wingspan: 64.75,
      height: 17.05,
      wing: { area: 442, meanChord: 7.4, span: 64.75 },
      gear: { nose: v(0, -5.0, -26.5), mainLeft: v(-5.3, -5.0, 2.2), mainRight: v(5.3, -5.0, 2.2), wheelRadius: 0.75, retractable: true },
      strikePoints: {
        tail: v(0, -1.0, 22),
        leftWingtip: v(-32.4, 1.5, 9),
        rightWingtip: v(32.4, 1.5, 9),
        leftEngine: v(-10.5, -4.1, -5),
        rightEngine: v(10.5, -4.1, -5),
        belly: v(0, -3.0, 0),
      },
      eyePoint: v(-0.6, 1.8, -27.5),
    },
    sources: ['https://en.wikipedia.org/wiki/Airbus_A350 (A350-900 specifications)', 'Approach and rotate speeds: estimates'],
  },
  {
    id: 'global8000',
    name: 'Global 8000',
    manufacturer: 'Bombardier',
    role: 'Ultra-long-range business jet',
    engineKind: 'turbofan',
    engines: 2,
    blurb: 'Fast business jet with rear-mounted engines. Short landings, Mach 0.95 top end.',
    specs: [
      { label: 'Length / span', value: '34 m / 32 m' },
      { label: 'Wing area', value: '116.5 m² (Global 7500 figure)' },
      { label: 'Basic operating / max take-off weight', value: '28,000 kg / 52,100 kg (Global 7500 figures)' },
      { label: 'Engines', value: '2 x GE Passport, 84.2 kN (+7%)' },
      { label: 'Speed', value: 'Mach 0.85 typical, 0.92 ultra-high; MMO 0.95' },
      { label: 'Ceiling', value: '51,000 ft' },
      { label: 'Take-off / landing distance', value: '1,760 m / 680 m' },
    ],
    speeds: { stallClean: 55, rotate: 64, approach: 57, maxOperating: 175, maxMach: 0.95 },
    minRunway: 1760,
    takeoffFlaps: 1 / 3,
    landingFlaps: 1,
    camera: { chaseDistance: 50, chaseHeight: 10 },
    geometry: {
      length: 33.8,
      wingspan: 31.7,
      height: 8.2,
      wing: { area: 116.5, meanChord: 3.9, span: 31.7 },
      gear: { nose: v(0, -2.3, -13.5), mainLeft: v(-1.9, -2.3, 1.6), mainRight: v(1.9, -2.3, 1.6), wheelRadius: 0.45, retractable: true },
      strikePoints: {
        tail: v(0, -0.6, 12),
        leftWingtip: v(-15.85, 0.4, 3.5),
        rightWingtip: v(15.85, 0.4, 3.5),
        belly: v(0, -1.4, 0),
      },
      eyePoint: v(-0.4, 0.9, -14.5),
    },
    sources: ['https://en.wikipedia.org/wiki/Bombardier_Global_7500 (Global 8000 / 7500 specifications)', 'Approach and rotate speeds: estimates'],
  },
  {
    id: 'f18',
    name: 'F/A-18C Hornet',
    manufacturer: 'McDonnell Douglas',
    role: 'Carrier-capable multirole fighter',
    engineKind: 'afterburningTurbofan',
    engines: 2,
    blurb: 'Rugged, forgiving twin-engine fighter that was built for carrier decks. Good in a turning fight.',
    specs: [
      { label: 'Length / span', value: '17.07 m / 11.43 m' },
      { label: 'Wing area', value: '37.16 m²' },
      { label: 'Empty / max take-off weight', value: '10,400 kg / 23,500 kg' },
      { label: 'Engines', value: '2 x F404-GE-402: 49 kN dry, 79 kN with afterburner' },
      { label: 'Max speed', value: 'Mach 1.8 at altitude' },
      { label: 'Service ceiling', value: '50,000 ft' },
      { label: 'g limits', value: '+7.5 / -3.0' },
    ],
    speeds: { stallClean: 56, rotate: 70, approach: 74, maxOperating: 380, maxMach: 1.8 },
    minRunway: 1100,
    minDeck: 300,
    takeoffFlaps: 1,
    landingFlaps: 1,
    camera: { chaseDistance: 24, chaseHeight: 5.5 },
    geometry: {
      length: 17.07,
      wingspan: 11.43,
      height: 4.66,
      wing: { area: 37.16, meanChord: 3.5, span: 11.43 },
      gear: { nose: v(0, -1.85, -6.0), mainLeft: v(-1.5, -1.85, 0.9), mainRight: v(1.5, -1.85, 0.9), wheelRadius: 0.35, retractable: true },
      strikePoints: {
        tail: v(0, 0.0, 7.6),
        leftWingtip: v(-5.7, -0.3, 3.0),
        rightWingtip: v(5.7, -0.3, 3.0),
        nose: v(0, -0.5, -9.0),
        belly: v(0, -1.2, 0),
      },
      eyePoint: v(0, 0.9, -6.2),
    },
    sources: ['https://en.wikipedia.org/wiki/McDonnell_Douglas_F/A-18_Hornet (F/A-18C specifications)', 'Approach and rotate speeds, runway need: estimates'],
  },
  {
    id: 'f35',
    name: 'F-35 Lightning II',
    manufacturer: 'Lockheed Martin',
    role: 'Fifth-generation stealth strike fighter',
    engineKind: 'afterburningTurbofan',
    engines: 1,
    blurb: 'Stealthy single-engine strike fighter with a big engine and very stable handling.',
    specs: [
      { label: 'Length / span', value: '15.67 m / 10.7 m' },
      { label: 'Wing area', value: '42.7 m²' },
      { label: 'Empty / max take-off weight', value: '13,290 kg / 31,800 kg' },
      { label: 'Engine', value: '1 x F135-PW-100: 128 kN dry, 191 kN with afterburner' },
      { label: 'Max speed', value: 'Mach 1.6 at altitude' },
      { label: 'Service ceiling', value: '50,000 ft' },
      { label: 'g limits', value: '+9.0 / -3.0' },
    ],
    speeds: { stallClean: 58, rotate: 74, approach: 76, maxOperating: 390, maxMach: 1.6 },
    minRunway: 1300,
    minDeck: 380,
    takeoffFlaps: 1,
    landingFlaps: 1,
    camera: { chaseDistance: 22, chaseHeight: 5.5 },
    geometry: {
      length: 15.67,
      wingspan: 10.7,
      height: 4.38,
      wing: { area: 42.7, meanChord: 4.9, span: 10.7 },
      gear: { nose: v(0, -1.77, -5.2), mainLeft: v(-1.5, -1.77, 1.0), mainRight: v(1.5, -1.77, 1.0), wheelRadius: 0.33, retractable: true },
      strikePoints: {
        tail: v(0, 0.2, 6.8),
        leftWingtip: v(-5.3, -0.3, 2.5),
        rightWingtip: v(5.3, -0.3, 2.5),
        nose: v(0, -0.5, -8.2),
        belly: v(0, -1.1, 0),
      },
      eyePoint: v(0, 0.9, -5.3),
    },
    sources: ['https://en.wikipedia.org/wiki/Lockheed_Martin_F-35_Lightning_II (F-35A specifications)', 'Approach and rotate speeds, runway need: estimates'],
  },
  {
    id: 'rafale',
    name: 'Dassault Rafale',
    manufacturer: 'Dassault Aviation',
    role: 'Carrier-capable delta-canard multirole fighter',
    engineKind: 'afterburningTurbofan',
    engines: 2,
    blurb: 'A French twin-engine delta-wing fighter with canards: very agile, quick to climb and happy at high angles of attack. It can land on a carrier deck.',
    specs: [
      { label: 'Length / span', value: '15.27 m / 10.80 m' },
      { label: 'Wing area', value: '45.7 m²' },
      { label: 'Empty / max take-off weight', value: '10,300 kg / 24,500 kg' },
      { label: 'Engines', value: '2 x M88-2: 50 kN dry, 75 kN with afterburner' },
      { label: 'Max speed', value: 'Mach 1.8 at altitude' },
      { label: 'Service ceiling', value: '50,000 ft' },
      { label: 'g limits', value: '+9 / -3.2' },
    ],
    speeds: { stallClean: 55, rotate: 68, approach: 72, maxOperating: 380, maxMach: 1.8 },
    minRunway: 1000,
    minDeck: 320,
    takeoffFlaps: 1,
    landingFlaps: 1,
    camera: { chaseDistance: 24, chaseHeight: 5.5 },
    geometry: {
      length: 15.27,
      wingspan: 10.8,
      height: 5.34,
      wing: { area: 45.7, meanChord: 4.6, span: 10.8 },
      gear: { nose: v(0, -2.15, -5.6), mainLeft: v(-1.9, -2.15, 0.9), mainRight: v(1.9, -2.15, 0.9), wheelRadius: 0.4, retractable: true },
      strikePoints: {
        tail: v(0, 0.3, 7.0),
        leftWingtip: v(-5.4, -0.3, 2.6),
        rightWingtip: v(5.4, -0.3, 2.6),
        nose: v(0, -0.3, -8.1),
        belly: v(0, -1.3, 0),
      },
      eyePoint: v(0, 1.2, -5.2),
    },
    sources: ['https://en.wikipedia.org/wiki/Dassault_Rafale (Rafale C / M specifications)', 'Approach and rotate speeds, runway need: estimates'],
  },
  {
    id: 'mig23',
    name: 'MiG-23MLD',
    manufacturer: 'Mikoyan-Gurevich',
    role: 'Variable-sweep interceptor fighter',
    engineKind: 'afterburningTurbofan',
    engines: 1,
    blurb: 'Fast, heavy Cold War fighter. Powerful but unforgiving: a hot approach and a high landing speed.',
    specs: [
      { label: 'Length / span', value: '16.71 m / 13.97 m spread, 7.78 m swept' },
      { label: 'Wing area', value: '37.35 m² spread, 34.16 m² swept' },
      { label: 'Empty / max take-off weight', value: '10,230 kg / 17,800 kg' },
      { label: 'Engine', value: '1 x R-35-300: 84 kN dry, 127.5 kN with afterburner' },
      { label: 'Max speed', value: 'Mach 2.35 at altitude' },
      { label: 'Service ceiling', value: '61,000 ft' },
      { label: 'g limits', value: '+8.0' },
    ],
    speeds: { stallClean: 72, rotate: 84, approach: 80, maxOperating: 410, maxMach: 2.35 },
    minRunway: 1500,
    takeoffFlaps: 1,
    landingFlaps: 1,
    camera: { chaseDistance: 24, chaseHeight: 5.5 },
    geometry: {
      length: 16.71,
      wingspan: 7.78,
      height: 4.82,
      wing: { area: 34.16, meanChord: 4.6, span: 7.78 },
      gear: { nose: v(0, -1.95, -5.5), mainLeft: v(-1.4, -1.95, 1.2), mainRight: v(1.4, -1.95, 1.2), wheelRadius: 0.35, retractable: true },
      strikePoints: {
        tail: v(0, -0.1, 7.8),
        leftWingtip: v(-3.9, -0.5, 3.5),
        rightWingtip: v(3.9, -0.5, 3.5),
        nose: v(0, -0.6, -8.9),
        belly: v(0, -1.2, 0),
      },
      eyePoint: v(0, 0.9, -5.0),
    },
    sources: ['https://en.wikipedia.org/wiki/Mikoyan-Gurevich_MiG-23 (MiG-23MLD specifications)', 'Flown with the wings swept as modelled, aerodynamics as an estimate; approach and rotate speeds, runway need: estimates'],
  },
  {
    id: 'c17',
    name: 'C-17 Globemaster III',
    manufacturer: 'Boeing',
    role: 'Strategic heavy airlifter',
    engineKind: 'turbofan',
    engines: 4,
    blurb: 'Four-engine heavy transport that can land on short runways, with reversers and big flaps.',
    specs: [
      { label: 'Length / span', value: '53.04 m / 51.75 m' },
      { label: 'Wing area', value: '353 m²' },
      { label: 'Empty / max take-off weight', value: '128,100 kg / 265,350 kg' },
      { label: 'Engines', value: '4 x F117-PW-100, 180 kN' },
      { label: 'Cruise', value: 'Mach 0.77' },
      { label: 'Service ceiling', value: '45,000 ft' },
      { label: 'Take-off / landing distance', value: '2,300 m / 1,060 m' },
    ],
    // Flown with a typical 70 t load, so the speeds are for about 200 t.
    speeds: { stallClean: 78, rotate: 78, approach: 70, maxOperating: 180, maxMach: 0.83 },
    minRunway: 1900,
    takeoffFlaps: 1 / 3,
    landingFlaps: 1,
    camera: { chaseDistance: 85, chaseHeight: 18 },
    geometry: {
      length: 53.04,
      wingspan: 51.75,
      height: 16.79,
      wing: { area: 353, meanChord: 7.2, span: 51.75 },
      gear: { nose: v(0, -4.55, -20.0), mainLeft: v(-5.0, -4.55, 1.5), mainRight: v(5.0, -4.55, 1.5), wheelRadius: 0.65, retractable: true },
      strikePoints: {
        tail: v(0, -1.0, 24.0),
        leftWingtip: v(-25.9, 3.5, 6.0),
        rightWingtip: v(25.9, 3.5, 6.0),
        leftEngine: v(-9.5, -3.6, -2.0),
        rightEngine: v(9.5, -3.6, -2.0),
        belly: v(0, -3.2, 0),
      },
      eyePoint: v(-0.6, 1.8, -23.0),
    },
    sources: ['https://en.wikipedia.org/wiki/Boeing_C-17_Globemaster_III (C-17A specifications)', 'Approach and rotate speeds, runway need: estimates'],
  },
  {
    id: 'seaplane',
    name: 'Cessna 172 Floatplane',
    manufacturer: 'Cessna',
    role: 'Light floatplane',
    engineKind: 'piston',
    engines: 1,
    floats: true,
    blurb: 'A light high-wing aircraft on floats. It takes off from and lands on water: use a seaport. Gentle, but heavier on the controls than the trainer.',
    specs: [
      { label: 'Length / span', value: '8.3 m / 11.0 m' },
      { label: 'Wing area', value: '16.2 m²' },
      { label: 'Max take-off weight', value: '1,150 kg on floats' },
      { label: 'Engine', value: '1 x 520 kW (game-tuned)' },
      { label: 'Cruise', value: '220 kt' },
    ],
    speeds: { stallClean: 26, rotate: 31, approach: 36, maxOperating: 160, maxMach: null },
    minRunway: 900,
    takeoffFlaps: 1 / 3,
    landingFlaps: 1 / 3,
    camera: { chaseDistance: 14, chaseHeight: 3.5 },
    geometry: {
      length: 8.3,
      wingspan: 11.0,
      height: 3.6,
      wing: { area: 16.2, meanChord: 1.5, span: 11.0 },
      gear: { nose: v(0, -1.6, -2.2), mainLeft: v(-1.6, -1.6, 0.9), mainRight: v(1.6, -1.6, 0.9), wheelRadius: 0.3, retractable: false },
      strikePoints: {
        tail: v(0, -0.2, 3.7),
        leftWingtip: v(-5.4, 0.9, -0.2),
        rightWingtip: v(5.4, 0.9, -0.2),
        nose: v(0, -0.3, -4.3),
        belly: v(0, -0.9, 0),
      },
      eyePoint: v(-0.35, 0.55, -1.1),
    },
    sources: ['https://en.wikipedia.org/wiki/Cessna_172 (specifications)', 'Float drag, rotate and approach speeds: estimates'],
  },
  {
    id: 'glider',
    name: 'Ballerina Glider',
    manufacturer: 'Sailplane',
    role: 'Single-seat sailplane',
    engineKind: 'piston',
    engines: 1,
    glider: true,
    blurb: 'A single-seat glider with no engine. You start high and glide: find rising air or trade height for distance, then land on a runway with its one wheel.',
    specs: [
      { label: 'Length / span', value: '7.0 m / 13.5 m' },
      { label: 'Wing area', value: '9.8 m²' },
      { label: 'Gross weight', value: '300 kg' },
      { label: 'Best glide', value: 'about 34:1' },
      { label: 'Speed range', value: '38 kt stall to 200 kt' },
    ],
    speeds: { stallClean: 19, rotate: 22, approach: 27, maxOperating: 70, maxMach: null },
    minRunway: 300,
    takeoffFlaps: 0,
    landingFlaps: 0,
    camera: { chaseDistance: 20, chaseHeight: 4.2 },
    geometry: {
      length: 7.0,
      wingspan: 13.55,
      height: 1.3,
      wing: { area: 9.8, meanChord: 0.72, span: 13.55 },
      gear: { nose: v(0, -0.8, -1.9), mainLeft: v(-0.12, -0.8, 0.1), mainRight: v(0.12, -0.8, 0.1), wheelRadius: 0.15, retractable: false },
      strikePoints: {
        tail: v(0, -0.2, 3.1),
        leftWingtip: v(-6.77, -0.2, 0.1),
        rightWingtip: v(6.77, -0.2, 0.1),
        nose: v(0, -0.3, -3.5),
        belly: v(0, -0.6, 0),
      },
      eyePoint: v(0, 0.2, -1.4),
    },
    sources: ['Typical 15 m class sailplane figures', 'Aerodynamics, speeds: estimates'],
  },
  {
    id: 'perlan',
    name: 'Perlan 2 Glider',
    manufacturer: 'Airbus Perlan Mission',
    role: 'High-altitude research glider',
    engineKind: 'piston',
    engines: 1,
    glider: true,
    blurb: 'A pressurised two-seat glider built to ride mountain waves to the edge of space. Very long wings and a very flat glide.',
    specs: [
      { label: 'Length / span', value: '9.8 m / 25.3 m' },
      { label: 'Wing area', value: '22 m²' },
      { label: 'Gross weight', value: '900 kg' },
      { label: 'Best glide', value: 'about 45:1' },
      { label: 'Record altitude', value: '76,124 ft' },
    ],
    speeds: { stallClean: 23, rotate: 26, approach: 31, maxOperating: 95, maxMach: null },
    minRunway: 500,
    takeoffFlaps: 0,
    landingFlaps: 0,
    camera: { chaseDistance: 30, chaseHeight: 6 },
    geometry: {
      length: 9.8,
      wingspan: 25.4,
      height: 2.6,
      wing: { area: 22, meanChord: 0.95, span: 25.4 },
      gear: { nose: v(0, -1.25, -1.7), mainLeft: v(-0.15, -1.25, 0.2), mainRight: v(0.15, -1.25, 0.2), wheelRadius: 0.2, retractable: false },
      strikePoints: {
        tail: v(0, -0.5, 3.5),
        leftWingtip: v(-12.7, -0.45, 0.2),
        rightWingtip: v(12.7, -0.45, 0.2),
        nose: v(0, -0.5, -4.2),
        belly: v(0, -0.9, 0),
      },
      eyePoint: v(0, 0.3, -1.6),
    },
    sources: ['https://en.wikipedia.org/wiki/Perlan_2 (specifications)', 'Aerodynamics, speeds: estimates'],
  },
]

/** Every flyable aircraft: the original fourteen and the extra fleet. */
export const AIRCRAFT: readonly AircraftInfo[] = [...BASE_AIRCRAFT, ...fleetInfos(BASE_AIRCRAFT)]

export function getAircraft(id: AircraftId): AircraftInfo {
  const a = AIRCRAFT.find((x) => x.id === id)
  if (!a) throw new Error(`Unknown aircraft: ${id}`)
  return a
}

/** Runway length (m) an aircraft needs at an airport of this class; Infinity where it cannot operate (airliners on a ship). */
export function runwayNeeded(aircraft: Pick<AircraftInfo, 'minRunway' | 'minDeck' | 'floats'>, airportClass: string): number {
  if (airportClass === 'seaport') return aircraft.floats ? aircraft.minRunway : Infinity
  // A floatplane needs water; every other aircraft needs a runway (or a deck).
  if (aircraft.floats) return Infinity
  return airportClass === 'carrier' ? (aircraft.minDeck ?? Infinity) : aircraft.minRunway
}
