import { useCareerStore } from '../career/careerStore'

/** The pilot's picture, or their initial on a coloured disc when they have none. */
export function Avatar({ name, size = 40 }: { name: string; size?: number }) {
  const avatar = useCareerStore((s) => s.avatar)
  const initial = (name.trim()[0] ?? 'P').toUpperCase()
  return avatar ? (
    <img className="avatar" src={avatar} width={size} height={size} alt={`${name}'s picture`} />
  ) : (
    <span className="avatar avatar-initial" style={{ width: size, height: size, fontSize: size * 0.46 }} aria-hidden="true">
      {initial}
    </span>
  )
}
