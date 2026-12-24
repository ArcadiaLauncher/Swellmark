import { realpath } from 'node:fs/promises'
import path from 'node:path'
import { AppError } from './config.ts'

/** Turns a bare file name into a real path, refusing anything that leads outside the folder. */
export async function fileInFolder(folder: string, name: string): Promise<string> {
  if (name !== path.basename(name)) throw new AppError('bad_file', 'Give only the file name, not a path.')
  const file = await realpath(path.join(folder, name)).catch(() => { throw new AppError('bad_file', `There is no "${name}" in ${folder}.`, 404) })
  if (path.dirname(file) !== await realpath(folder)) throw new AppError('bad_file', 'That file points outside its folder.')
  return file
}
