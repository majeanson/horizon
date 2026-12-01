// Where the e2e server listens: 5173 unless E2E_PORT says otherwise. An
// unattended DevHub job sets it to a free port, so its run never reuses a dev
// server already on 5173 (reuseExistingServer) or fights another suite for it.
export const PORT = Number(process.env.E2E_PORT) || 5173
export const ORIGIN = `http://127.0.0.1:${PORT}`
