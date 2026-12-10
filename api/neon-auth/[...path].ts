import { proxyToNeon } from '../../server/neonProxy'

// Neon Auth for this project (see README, "Deploying"). Set NEON_AUTH_BASE_URL in Vercel to use your own.
const BASE = process.env.NEON_AUTH_BASE_URL ?? 'https://ep-dark-paper-besuetka.neonauth.c-9.us-east-2.aws.neon.tech/neondb/auth'

const handle = (request: Request): Promise<Response> => proxyToNeon(request, BASE)

export const GET = handle
export const POST = handle
export const PUT = handle
export const PATCH = handle
export const DELETE = handle
export const OPTIONS = handle
