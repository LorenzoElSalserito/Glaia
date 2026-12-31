import { z } from 'zod'

/**
 * "Show this provider", left by the assistants' server for the open app in
 * the data folder. The app takes the file away before it acts: a file still
 * there after a while means that Glaia is not open.
 */
export const OPEN_REQUEST_FILE = 'open-request.json'

export const OpenRequestSchema = z.object({ providerId: z.string().min(1).max(64) })
