import { useMultiplayerStore } from '../state/multiplayerStore'

/** A private dogfight room: its owner turns G-LOC on or off for everyone and can hand the room on. The others see who decides. */
export function RoomOwner() {
  const room = useMultiplayerStore((s) => s.roomState)
  const myId = useMultiplayerStore((s) => s.myId)
  const roster = useMultiplayerStore((s) => s.roster)
  const setRoomGloc = useMultiplayerStore((s) => s.setRoomGloc)
  const giveRoom = useMultiplayerStore((s) => s.giveRoom)
  if (!room) return null
  const state = room.gloc ? 'on' : 'off'
  if (room.owner !== myId) {
    const owner = roster.find((p) => p.id === room.owner)?.name ?? 'another pilot'
    return (
      <p className="note">
        Room owner: {owner}. G-LOC for everyone: {state}.
      </p>
    )
  }
  const others = roster.filter((p) => p.id !== myId)
  return (
    <div className="menu-buttons" role="group" aria-label="Room owner">
      <p className="note">You own this room.</p>
      <button type="button" className="btn" aria-pressed={room.gloc} onClick={() => setRoomGloc(!room.gloc)}>
        G-LOC for everyone: {state}
      </button>
      {others.map((p) => (
        <button key={p.id} type="button" className="btn" onClick={() => giveRoom(p.id)}>
          Make {p.name} the owner
        </button>
      ))}
    </div>
  )
}
