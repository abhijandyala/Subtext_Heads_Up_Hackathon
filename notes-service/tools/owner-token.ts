// Prints the phone's API token (T10): `Authorization: Bearer <token>`.
//   npm run owner-token
// Treat it like a password: it can invite and remove teammates.
import { loadConfig, loadEnvFile } from '../src/config.ts'
import { Store } from '../src/store.ts'

loadEnvFile(process.env.NOTES_ENV_FILE ?? '.env')
const config = loadConfig()
const store = new Store(config.dbPath)
const token = config.ownerToken ?? store.getKv('owner_token')
store.close()
if (!token) {
  console.error('no owner token yet: run `npm run dev` once first')
  process.exitCode = 1
} else console.log(token)
