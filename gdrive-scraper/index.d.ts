/// <reference types="node" />
import { Readable } from 'stream'

declare function gdrive(url: string, options?: gdrive.GdriveOptions): Promise<gdrive.GdriveFile>

declare namespace gdrive {
  interface GdriveInfo {
    /** Google Drive file id */
    id: string
    fileName: string
    mimetype: string | null
    /** Size in bytes, null when Google does not report it */
    size: number | null
    /** Human readable size, e.g. "15.75 KB" */
    sizeText: string | null
    /** Direct download url (short lived for large files) */
    downloadUrl: string
    viewUrl: string
  }

  interface GdriveFile extends GdriveInfo {
    size: number
    sizeText: string
    /** The file content */
    data: Buffer
  }

  interface GdriveOptions {
    /** Reject files bigger than this many bytes instead of loading them into memory */
    maxSize?: number
  }

  /** Get the info and the content (Buffer) of a public Google Drive file. */
  function gdrive(url: string, options?: GdriveOptions): Promise<GdriveFile>
  /** Get only the info of a public Google Drive file, nothing is downloaded. */
  function gdriveInfo(url: string): Promise<GdriveInfo>
  /** Download the file to a folder (existing, or ending with "/") or to a full file path. */
  function gdriveDl(url: string, dest?: string): Promise<GdriveInfo & { path: string }>
  /** Get the info and a readable stream of the content, best for big files. */
  function gdriveStream(url: string): Promise<GdriveInfo & { stream: Readable }>
  /** Extract the file id from a Google Drive url. Throws on invalid urls and folders. */
  function getFileId(url: string): string
  function formatSize(bytes: number | null | undefined): string | null
  const _default: typeof gdrive
  export { _default as default }
}

export = gdrive
