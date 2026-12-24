// Imported first, before the server reads its settings.
// The home is a plain folder in the user's profile, not AppData: Windows gives some packaged programs (the Claude app
// is one) a private copy of AppData, so the app and Claude's tools would each see different data there.
import { homedir } from 'node:os'
import path from 'node:path'

process.env.SWELLMARK_HOME ||= path.join(homedir(), 'Swellmark')
if (process.versions.electron && process.type === 'browser') process.env.SWELLMARK_DESKTOP = '1'
